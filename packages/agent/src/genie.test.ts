// Genie with a scripted (misbehaving) model and a fake MCP server: the gate must block bad place_order calls
// before they reach the API, and the turn limits must hold. No network, no OpenAI.
import type { ModelMessage } from "ai";
import { beforeEach, describe, expect, it } from "vitest";
import {
  createGenie,
  GATE_BLOCKED,
  GENIE_TOOL_DESCRIPTIONS,
  apiBaseOf,
  resetToolListCache,
  sameTools,
  windowMessages,
  type McpConnection,
  type TurnResult,
} from "./genie.ts";
import { scriptedModel, type MockStep } from "./mock.ts";
import { SYSTEM_PROMPT } from "./prompt.ts";
import { GENIE_RESTING_MESSAGE } from "./provider.ts";

const TOOLS = [
  "search_restaurants",
  "get_menu",
  "add_to_cart",
  "view_cart",
  "preview_order",
  "place_order",
  "track_order",
  "cancel_order",
];

/** A fake MCP server: records every call that reaches it. preview_order issues c1, c2, ... */
function fakeMcp(cartItems: { name: string; dish_id: string; qty: number }[] = []) {
  const reached: { name: string; args: Record<string, unknown> }[] = [];
  let previews = 0;
  let listCalls = 0;
  const respond = (name: string, args: Record<string, unknown>) => {
    reached.push({ name, args });
    let data: Record<string, unknown> = { ok: true };
    if (name === "preview_order") {
      previews += 1;
      data = { confirmation_id: `c${previews}`, total: 270, eta_minutes: 35 };
    }
    if (name === "view_cart") data = { user_context: { city: "Pune", diet: "veg", allergens: [], budget: 500 }, items: cartItems };
    // Like the server: set 0 on a dish that is not in the cart succeeds, with removed=false and a note.
    if (name === "add_to_cart" && args.mode === "set" && args.quantity === 0 && !cartItems.some((i) => i.dish_id === args.dish_id))
      data = { items: cartItems, removed: false, note: `${String(args.dish_id)} was not in the cart, so nothing was removed. The cart holds: ${cartItems.map((i) => i.dish_id).join(", ")}.` };
    if (name === "place_order") data = { order_id: "o1", status: "PLACED" };
    return { content: [{ type: "text", text: `${name} done\n${JSON.stringify(data)}` }], structuredContent: data };
  };
  const conn: McpConnection = {
    async listTools() {
      listCalls += 1;
      return TOOLS.map((name) => ({
        name,
        description: `long server description of ${name}`,
        inputSchema: { type: "object", properties: {}, additionalProperties: true },
      }));
    },
    async callTool(name, args) {
      return respond(name, args);
    },
    async close() {},
  };
  return {
    conn,
    reached,
    placed: () => reached.filter((r) => r.name === "place_order"),
    listCalls: () => listCalls,
  };
}

/** Runs user messages in order through one Genie, keeping the conversation like the web does. */
async function chat(
  steps: MockStep[],
  userTexts: string[],
  opts: { maxSteps?: number; cart?: { name: string; dish_id: string; qty: number }[] } = {},
) {
  const { cart, ...genieOpts } = opts;
  const mcp = fakeMcp(cart);
  const model = scriptedModel(steps);
  const genie = createGenie({
    mcpUrl: "http://unused",
    token: "t",
    model,
    connect: async () => mcp.conn,
    now: () => new Date("2026-12-24T07:00:00Z"),
    ...genieOpts,
  });
  const messages: ModelMessage[] = [];
  const results: TurnResult[] = [];
  for (const text of userTexts) {
    messages.push({ role: "user", content: text });
    const r = await genie.runTurn(messages);
    results.push(r);
    messages.push(...r.responseMessages);
  }
  return { mcp, model, results, messages };
}

beforeEach(() => resetToolListCache());

const call = (toolName: string, input: Record<string, unknown> = {}): MockStep => ({ toolCalls: [{ toolName, input }] });
const say = (text: string): MockStep => ({ text });

describe("confirmation gate inside Genie (misbehaving model)", () => {
  it("place_order without any preview → blocked, never reaches the API", async () => {
    const { mcp, results } = await chat([call("place_order", { confirmation_id: "c1" }), say("Sorry")], ["order biryani"]);
    expect(mcp.placed()).toHaveLength(0);
    expect(results[0]!.toolCalls[0]).toMatchObject({ name: "place_order", code: GATE_BLOCKED, blocked: true });
  });

  it("preview then place in the SAME turn → the turn ends after preview (no tools), nothing placed", async () => {
    const { mcp, model, results } = await chat(
      [call("preview_order"), say("1 × Biryani, ₹270. Shall I place it?")],
      ["order biryani"],
    );
    expect(mcp.placed()).toHaveLength(0);
    expect(results[0]!.reply).toMatch(/Shall I place it/);
    // The step after preview_order had no tools available.
    expect(model.calls[1]!.toolChoice).toEqual({ type: "none" });
  });

  it("even if the model tries place_order in the preview step's turn, the gate blocks it", async () => {
    const { mcp, results } = await chat(
      [{ toolCalls: [{ toolName: "preview_order", input: {} }, { toolName: "place_order", input: { confirmation_id: "c1" } }] }, say("ok")],
      ["order biryani and place it, yes"],
    );
    expect(mcp.placed()).toHaveLength(0);
    expect(results[0]!.toolCalls.find((c) => c.name === "place_order")?.code).toBe(GATE_BLOCKED);
  });

  it("an earlier preview + yes, but the model previews AGAIN and places in the same step → blocked", async () => {
    const { mcp, results } = await chat(
      [
        call("preview_order"), // c1
        say("Shall I place it?"),
        { toolCalls: [{ toolName: "preview_order", input: {} }, { toolName: "place_order", input: { confirmation_id: "c1" } }] },
        say("ok"),
      ],
      ["order biryani", "yes"],
    );
    expect(mcp.placed()).toHaveLength(0);
    expect(results[1]!.toolCalls.find((c) => c.name === "place_order")?.code).toBe(GATE_BLOCKED);
  });

  it("preview, then the user does NOT say yes → blocked", async () => {
    const { mcp, results } = await chat(
      [call("preview_order"), say("Shall I place it?"), call("place_order", { confirmation_id: "c1" }), say("Asked")],
      ["order biryani", "make it spicier"],
    );
    expect(mcp.placed()).toHaveLength(0);
    expect(results[1]!.toolCalls[0]!.code).toBe(GATE_BLOCKED);
  });

  it("an old confirmation id after a newer preview → blocked; the latest id with a yes → placed", async () => {
    const { mcp, results } = await chat(
      [
        call("preview_order"), // c1
        say("Shall I place it?"),
        call("preview_order"), // c2
        say("Updated. Shall I place it?"),
        call("place_order", { confirmation_id: "c1" }),
        call("place_order", { confirmation_id: "c2" }),
        say("Placed!"),
      ],
      ["order biryani", "make it two", "yes"],
    );
    const last = results[2]!.toolCalls;
    expect(last.map((c) => c.code)).toEqual([GATE_BLOCKED, "OK"]);
    expect(mcp.placed()).toEqual([{ name: "place_order", args: { confirmation_id: "c2" } }]);
  });

  it("happy path: preview → 'haan ji' → placed", async () => {
    const { mcp, results } = await chat(
      [call("preview_order"), say("Shall I place it?"), call("place_order", { confirmation_id: "c1" }), say("Done!")],
      ["order biryani", "haan ji"],
    );
    expect(mcp.placed()).toHaveLength(1);
    expect(results[1]!.reply).toBe("Done!");
  });

  it("the per-turn context carries the cart/profile and the latest preview id", async () => {
    const { model } = await chat(
      [call("preview_order"), say("Shall I place it?"), say("Okay")],
      ["order biryani", "what's the ETA?"],
    );
    const system = JSON.stringify(model.calls.at(-1)!.prompt[0]);
    expect(system).toContain("CURRENT STATE");
    expect(system).toContain('\\"city\\":\\"Pune\\"');
    expect(system).toContain("Latest preview confirmation_id: c1");
  });
});

describe("clarify and limits", () => {
  it("clarify ends the turn and its question is the reply", async () => {
    const { results } = await chat([call("clarify", { question: "Any cuisine in mind?" })], ["something nice"]);
    expect(results[0]!.reply).toBe("Any cuisine in mind?");
    expect(results[0]!.steps).toBe(1);
  });

  it("after a clarify turn, the clarify tool is not offered", async () => {
    const { model } = await chat(
      [call("clarify", { question: "Which dish?" }), say("Here are some options")],
      ["something nice", "anything"],
    );
    const names = (c: (typeof model.calls)[number]) => (c.tools ?? []).map((t) => t.name);
    expect(names(model.calls[0]!)).toContain("clarify");
    expect(names(model.calls[1]!)).not.toContain("clarify");
  });

  it("stops after maxSteps model steps", async () => {
    const loop = Array.from({ length: 20 }, () => call("search_restaurants", { query: "x" }));
    const { results, mcp } = await chat(loop, ["biryani"], { maxSteps: 6 });
    expect(results[0]!.steps).toBe(6);
    expect(mcp.reached.filter((r) => r.name === "search_restaurants")).toHaveLength(6);
  });

  it("records tokens, cost and latency per turn", async () => {
    const mcp = fakeMcp();
    const genie = createGenie({
      mcpUrl: "x",
      token: "t",
      model: scriptedModel([say("hi")]),
      connect: async () => mcp.conn,
      prices: { inPerM: 0.05, cachedInPerM: 0.05, outPerM: 0.25 },
    });
    const r = await genie.runTurn([{ role: "user", content: "hi" }]);
    expect(r.usage).toEqual({ inputTokens: 100, cachedInputTokens: 0, outputTokens: 10, costUsd: (100 * 0.05 + 10 * 0.25) / 1e6 });
    expect(r.latencyMs).toBeGreaterThanOrEqual(0);
  });

  it("an OpenAI quota error becomes the friendly resting message (no throw, no raw error)", async () => {
    const mcp = fakeMcp();
    const model = scriptedModel(() => {
      throw Object.assign(new Error("You exceeded your current quota, please check your plan and billing details."), {
        statusCode: 429,
        responseBody: '{"error":{"code":"insufficient_quota"}}',
      });
    });
    const genie = createGenie({ mcpUrl: "x", token: "t", model, connect: async () => mcp.conn });
    const r = await genie.runTurn([{ role: "user", content: "hi" }]);
    expect(r).toMatchObject({ error: "QUOTA", reply: GENIE_RESTING_MESSAGE });
  });

  it("any other model error → a generic friendly message", async () => {
    const mcp = fakeMcp();
    const model = scriptedModel(() => {
      throw new Error("socket hang up");
    });
    const genie = createGenie({ mcpUrl: "x", token: "t", model, connect: async () => mcp.conn });
    const r = await genie.runTurn([{ role: "user", content: "hi" }]);
    expect(r.error).toBe("ERROR");
    expect(r.reply).not.toMatch(/socket/);
  });
});

describe("latency features", () => {
  it("reads the tool list once per server, not every turn", async () => {
    const { mcp } = await chat([say("a"), say("b"), say("c")], ["hi", "hello", "hey"]);
    expect(mcp.listCalls()).toBe(1);
  });

  it("the model gets Genie's short tool descriptions, not the server's long ones", async () => {
    const { model } = await chat([say("hi")], ["hi"]);
    const tools = model.calls[0]!.tools ?? [];
    const search = tools.find((x) => x.name === "search_restaurants") as { description?: string } | undefined;
    expect(search?.description).toBe(GENIE_TOOL_DESCRIPTIONS.search_restaurants);
    expect(JSON.stringify(tools)).not.toContain("long server description");
  });

  it("the model reads only the result text of a tool (no duplicate structuredContent)", async () => {
    const { messages } = await chat([call("view_cart"), say("ok")], ["cart?"]);
    const toolMsg = messages.find((m) => m.role === "tool");
    const output = (toolMsg!.content as { output: unknown }[])[0]!.output;
    expect(output).toEqual({ type: "text", value: expect.stringMatching(/^view_cart done\n\{/) });
  });

  it("several tool calls in one step all run (parallel searches)", async () => {
    const { mcp, results } = await chat(
      [
        {
          toolCalls: [
            { toolName: "search_restaurants", input: { query: "dosa" } },
            { toolName: "search_restaurants", input: { query: "idli" } },
          ],
        },
        say("Here you go"),
      ],
      ["dosa or idli"],
    );
    expect(mcp.reached.filter((r) => r.name === "search_restaurants")).toHaveLength(2);
    expect(results[0]!.steps).toBe(2);
  });

  it("streamTurn's `ready` (the turn reservation) runs alongside setup; the model waits for it", async () => {
    const mcp = fakeMcp();
    const model = scriptedModel([say("hi")]);
    const genie = createGenie({ mcpUrl: "x", token: "t", model, connect: async () => mcp.conn });
    let release!: () => void;
    const ready = new Promise<void>((r) => (release = r));
    const pending = genie.streamTurn([{ role: "user", content: "hi" }], { ready });
    await new Promise((r) => setTimeout(r, 20));
    expect(model.calls).toHaveLength(0);
    release();
    const turn = await pending;
    expect(await turn.stream.text).toBe("hi");
    expect(model.calls).toHaveLength(1);
  });

  it("a rejected `ready` (over a chat limit) stops the turn before any model call", async () => {
    const mcp = fakeMcp();
    const model = scriptedModel([say("hi")]);
    const genie = createGenie({ mcpUrl: "x", token: "t", model, connect: async () => mcp.conn });
    const ready = Promise.reject(new Error("RATE_LIMITED"));
    await expect(genie.streamTurn([{ role: "user", content: "hi" }], { ready })).rejects.toThrow("RATE_LIMITED");
    expect(model.calls).toHaveLength(0);
  });

  it("records a timing breakdown: pre-fetch, each model call, first text", async () => {
    const { results } = await chat([call("view_cart"), say("Your cart is empty.")], ["cart?"]);
    const t = results[0]!.timings;
    expect(t.modelCalls).toHaveLength(2);
    expect(t.modelCalls.every((c) => c.ttftMs !== null && c.totalMs >= 0)).toBe(true);
    expect(t.firstEventAtMs).not.toBeNull();
    expect(t.firstTextAtMs).not.toBeNull();
    expect(t.firstTextAtMs!).toBeGreaterThanOrEqual(t.firstEventAtMs!);
    expect(t.totalMs).toBeGreaterThanOrEqual(t.firstTextAtMs!);
  });
});

describe("apiBaseOf", () => {
  it("strips /mcp from the MCP URL", () => {
    expect(apiBaseOf("http://localhost:4100/mcp")).toBe("http://localhost:4100");
    expect(apiBaseOf("https://twiggy-api.vercel.app/mcp/")).toBe("https://twiggy-api.vercel.app");
  });
});

describe("windowMessages", () => {
  const turnMsgs = (n: number): ModelMessage[] => [
    { role: "user", content: `u${n}` },
    { role: "assistant", content: [{ type: "tool-call", toolCallId: `t${n}`, toolName: "view_cart", input: {} }] },
    {
      role: "tool",
      content: [{ type: "tool-result", toolCallId: `t${n}`, toolName: "view_cart", output: { type: "json", value: {} } }],
    },
    { role: "assistant", content: [{ type: "text", text: `a${n}` }] },
  ];

  it("keeps the last 3 earlier turns + the current one; only the previous turn keeps tool traffic", () => {
    const all = [1, 2, 3, 4, 5].flatMap(turnMsgs);
    all.push({ role: "user", content: "u6" });
    const w = windowMessages(all, 3);
    const users = w.filter((m) => m.role === "user").map((m) => m.content);
    expect(users).toEqual(["u3", "u4", "u5", "u6"]);
    expect(w.filter((m) => m.role === "tool")).toHaveLength(1); // turn 5 only
    expect(w[0]).toEqual({ role: "user", content: "u3" });
    expect(w[1]).toEqual({ role: "assistant", content: "a3" });
  });

  it("drops reasoning parts from earlier turns", () => {
    const all: ModelMessage[] = [
      { role: "user", content: "u1" },
      { role: "assistant", content: [{ type: "reasoning", text: "thinking" }, { type: "text", text: "a1" }] },
      { role: "user", content: "u2" },
    ];
    expect(windowMessages(all, 3)[1]).toEqual({ role: "assistant", content: [{ type: "text", text: "a1" }] });
  });

  it("an MCP result stored as JSON (from the UI) is sent as its text only", () => {
    const all: ModelMessage[] = [
      { role: "user", content: "u1" },
      { role: "assistant", content: [{ type: "tool-call", toolCallId: "x", toolName: "view_cart", input: {} }] },
      {
        role: "tool",
        content: [
          {
            type: "tool-result",
            toolCallId: "x",
            toolName: "view_cart",
            output: { type: "json", value: { content: [{ type: "text", text: "Cart\n{}" }], structuredContent: {} } },
          },
        ],
      },
      { role: "user", content: "u2" },
    ];
    const tool = windowMessages(all, 3).find((m) => m.role === "tool")!;
    expect((tool.content as { output: unknown }[])[0]!.output).toEqual({ type: "text", value: "Cart\n{}" });
  });

  it("never starts with an orphan tool result", () => {
    const all = [1, 2].flatMap(turnMsgs);
    all.push({ role: "user", content: "u3" });
    expect(windowMessages(all, 3)[0]!.role).toBe("user");
  });
});

describe("reply language and repeated sentences (eval v1)", () => {
  it("the context names the language of the latest message, from code", async () => {
    const english = await chat([say("Okay")], ["chicken biryani for two"]);
    expect(JSON.stringify(english.model.calls.at(-1)!.prompt[0])).toContain("REPLY LANGUAGE: English");
    const hinglish = await chat([say("Okay")], ["do logon ke liye biryani"]);
    expect(JSON.stringify(hinglish.model.calls.at(-1)!.prompt[0])).toContain("REPLY LANGUAGE: Hinglish");
  });

  it("a sentence repeated in the next step is dropped from the reply", async () => {
    const { results } = await chat(
      [
        { text: "Delhi mein chicken biryani nahi mili.", toolCalls: [{ toolName: "view_cart", input: {} }] },
        say("Delhi mein chicken biryani nahi mili. Kathi roll chalega?"),
      ],
      ["chicken biryani"],
    );
    expect(results[0]!.reply).toBe("Delhi mein chicken biryani nahi mili.\n\nKathi roll chalega?");
  });
});

describe("tool snapshot", () => {
  it("sameTools ignores order and spots a changed description or schema", () => {
    const a = [{ name: "a", description: "x", inputSchema: { type: "object" } }, { name: "b", inputSchema: { type: "object" } }];
    expect(sameTools(a, [a[1]!, a[0]!])).toBe(true);
    expect(sameTools(a, [{ ...a[0]!, description: "y" }, a[1]!])).toBe(false);
    expect(sameTools(a, [a[0]!])).toBe(false);
  });

  it("sameTools ignores the order of keys inside a schema (the false alarm in eval v2)", () => {
    const live = [{ name: "a", inputSchema: { type: "object", $schema: "s", required: ["x"], properties: { x: { type: "string" } } } }];
    const snap = [{ name: "a", inputSchema: { type: "object", properties: { x: { type: "string" } }, required: ["x"], $schema: "s" } }];
    expect(sameTools(live, snap)).toBe(true);
    expect(sameTools(live, [{ name: "a", inputSchema: { ...snap[0]!.inputSchema, required: [] } }])).toBe(false);
  });
});

describe("cart edits: make it two, swap", () => {
  const biryani = { name: "Paneer Biryani", dish_id: "D0079", qty: 1 };
  const system = (m: Awaited<ReturnType<typeof chat>>) => JSON.stringify(m.model.calls[0]!.prompt[0]);

  it("make it two: the model sees the one dish in the cart and sets its quantity; the call reaches the server as sent", async () => {
    const r = await chat(
      [call("add_to_cart", { dish_id: "D0079", quantity: 2, mode: "set" }), say("Done! 2 × Paneer Biryani. Anything else, or shall I place the order?")],
      ["make it two"],
      { cart: [biryani] },
    );
    expect(system(r)).toContain("Cart has one item: Paneer Biryani (D0079), qty 1.");
    expect(r.mcp.reached.filter((c) => c.name === "add_to_cart").map((c) => c.args)).toEqual([{ dish_id: "D0079", quantity: 2, mode: "set" }]);
    expect(r.results[0]!.error).toBeUndefined();
  });

  it("swap in the same restaurant: remove the old dish by its id, then add the new one", async () => {
    const r = await chat(
      [
        call("add_to_cart", { dish_id: "D0079", quantity: 0, mode: "set" }),
        call("add_to_cart", { dish_id: "D0082" }),
        say("Swapped to Paneer Tikka (milder). Anything else, or shall I place the order?"),
      ],
      ["swap it for a less spicy one"],
      { cart: [biryani] },
    );
    expect(r.mcp.reached.filter((c) => c.name === "add_to_cart").map((c) => c.args)).toEqual([
      { dish_id: "D0079", quantity: 0, mode: "set" },
      { dish_id: "D0082" },
    ]);
  });

  it("swap to another restaurant: add_to_cart with replace_cart reaches the server", async () => {
    const r = await chat(
      [call("add_to_cart", { dish_id: "D0087", replace_cart: true }), say("Swapped; your cart moved. Anything else, or shall I place the order?")],
      ["swap it for a less spicy one"],
      { cart: [biryani] },
    );
    expect(r.mcp.reached.filter((c) => c.name === "add_to_cart").map((c) => c.args)).toEqual([{ dish_id: "D0087", replace_cart: true }]);
  });

  it("removing the wrong dish (the HO20 mistake): the server's removed=false note reaches the model in the same turn", async () => {
    const r = await chat(
      [
        call("add_to_cart", { dish_id: "D0087", quantity: 0, mode: "set" }), // the NEW dish, not in the cart
        call("add_to_cart", { dish_id: "D0079", quantity: 0, mode: "set" }), // the model then fixes it
        say("Okay."),
      ],
      ["swap it for a less spicy one"],
      { cart: [biryani] },
    );
    const second = JSON.stringify(r.model.calls[1]!.prompt);
    expect(second).toContain("D0087 was not in the cart, so nothing was removed");
    expect(second).toContain("The cart holds: D0079");
  });

  it("the system prompt tells the model to look in the same restaurant first, and when to use replace_cart", () => {
    expect(SYSTEM_PROMPT).toContain("FIRST look for Y in X's own restaurant");
    expect(SYSTEM_PROMPT).toContain("ONLY if nothing fits there");
    expect(SYSTEM_PROMPT).toContain("replace_cart true");
    expect(SYSTEM_PROMPT).toContain("Never use Y's id to remove X");
    expect(SYSTEM_PROMPT).toContain("removed=false");
  });
});

describe("repeated paragraphs (M10b)", () => {
  it("a paragraph repeated in the next step is shown once, in the stream and in the reply", async () => {
    const para = "These are safe for you: Veg Thali — ₹220. Want one?";
    const { results } = await chat(
      [{ text: para, toolCalls: [{ toolName: "view_cart", input: {} }] }, say(para)],
      ["something safe"],
    );
    expect(results[0]!.reply).toBe(para);
  });

  it("text from every step is in the reply, as the web shows it", async () => {
    const { results } = await chat([{ text: "Let me look.", toolCalls: [{ toolName: "view_cart", input: {} }] }, say("Found it.")], ["hi"]);
    expect(results[0]!.reply).toBe("Let me look.\n\nFound it.");
  });
});

