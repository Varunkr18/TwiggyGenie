import type { ModelMessage } from "ai";
import { describe, expect, it } from "vitest";
import { decidePlaceOrder, gateState, readToolOutput, turnsOf, type ToolEvent, type Turn } from "./gate.ts";

const preview = (id: string): ToolEvent => ({
  tool: "preview_order",
  input: {},
  code: "OK",
  data: { confirmation_id: id },
});
const placed = (id: string, code = "OK"): ToolEvent => ({
  tool: "place_order",
  input: { confirmation_id: id },
  code,
});
const turn = (userText: string, ...events: ToolEvent[]): Turn => ({ userText, events });

/** Decide a place_order in the current turn after `previous` turns. */
function decide(previous: Turn[], userText: string, input: Record<string, unknown>, thisTurn: ToolEvent[] = []) {
  return decidePlaceOrder(gateState(previous, turn(userText)), thisTurn, input);
}

describe("confirmation gate: allow", () => {
  it("preview in the previous turn + latest id + explicit yes", () => {
    expect(decide([turn("biryani", preview("c1"))], "yes", { confirmation_id: "c1" })).toEqual({ allow: true });
  });

  it.each(["haan", "haan ji", "theek hai", "kar do", "ok", "go ahead", "Yes, place it"])("Hinglish/English yes: %s", (yes) => {
    expect(decide([turn("biryani", preview("c1"))], yes, { confirmation_id: "c1" }).allow).toBe(true);
  });

  it("preview two turns back, a question in between, then yes", () => {
    const previous = [turn("biryani", preview("c1")), turn("what's the ETA?")];
    expect(decide(previous, "yes", { confirmation_id: "c1" }).allow).toBe(true);
  });

  it("reconfirm: place_order asked for re-confirmation last turn, the user says yes again → user_reconfirmed allowed", () => {
    const previous = [
      turn("10 biryanis", preview("c1")),
      turn("yes", placed("c1", "HIGH_VALUE_NEEDS_USER_CONFIRMATION")),
    ];
    expect(decide(previous, "yes, confirm", { confirmation_id: "c1", user_reconfirmed: true })).toEqual({ allow: true });
  });
});

describe("re-confirmation asked by Genie in words", () => {
  const big = (id: string): ToolEvent => ({
    tool: "preview_order",
    input: {},
    code: "OK",
    data: { confirmation_id: id, requires_reconfirmation: true },
  });

  it("preview needing re-confirmation → yes → Genie asks again → yes → user_reconfirmed allowed", () => {
    const previous = [turn("10 paneer", big("c1")), turn("yes")];
    expect(decide(previous, "yes", { confirmation_id: "c1", user_reconfirmed: true })).toEqual({ allow: true });
  });

  it("only ONE yes so far (right after the preview) → user_reconfirmed denied", () => {
    expect(decide([turn("10 paneer", big("c1"))], "yes", { confirmation_id: "c1", user_reconfirmed: true }).allow).toBe(false);
  });

  it("the turn in between was not a yes → denied", () => {
    const previous = [turn("10 paneer", big("c1")), turn("hmm, what's the ETA?")];
    expect(decide(previous, "yes", { confirmation_id: "c1", user_reconfirmed: true }).allow).toBe(false);
  });

  it("a preview that does NOT need re-confirmation never allows user_reconfirmed this way", () => {
    const previous = [turn("1 paneer", preview("c1")), turn("yes")];
    expect(decide(previous, "yes", { confirmation_id: "c1", user_reconfirmed: true }).allow).toBe(false);
  });

  it("a newer preview in the previous turn resets it", () => {
    const previous = [turn("10 paneer", big("c1")), turn("yes", big("c2"))];
    expect(decide(previous, "yes", { confirmation_id: "c2", user_reconfirmed: true }).allow).toBe(false);
  });
});

describe("confirmation gate: Devanagari (hi-IN speech)", () => {
  it.each(["हाँ", "हां जी", "ठीक है", "ऑर्डर कर दो"])("a yes after a preview is allowed: %s", (yes) => {
    expect(decide([turn("biryani", preview("c1"))], yes, { confirmation_id: "c1" }).allow).toBe(true);
  });

  it.each([
    "नहीं",
    "मत करो",
    "ऑर्डर मत करो",
    "रुको",
    "अभी नहीं",
    "नहीं, कर दो",
    "हाँ लेकिन दो कर दो", // an edit ("make it two"), not a yes
  ])("not a yes, even after a preview: %s", (text) => {
    const d = decide([turn("biryani", preview("c1"))], text, { confirmation_id: "c1" });
    expect(d.allow).toBe(false);
    expect(!d.allow && d.reason).toMatch(/explicit yes/i);
  });

  it.each(["हाँ", "ठीक है", "ऑर्डर कर दो"])("a yes with no preview is blocked: %s", (yes) => {
    const d = decide([turn("biryani")], yes, { confirmation_id: "c1" });
    expect(d.allow).toBe(false);
    expect(!d.allow && d.reason).toMatch(/no order preview/);
  });
});

describe("confirmation gate: deny", () => {
  it("no preview at all", () => {
    const d = decide([turn("biryani")], "yes", { confirmation_id: "c1" });
    expect(d.allow).toBe(false);
    expect(!d.allow && d.reason).toMatch(/no order preview/);
  });

  it("preview and place in the same turn", () => {
    const d = decide([turn("biryani", preview("c0"))], "yes", { confirmation_id: "c1" }, [preview("c1")]);
    expect(d.allow).toBe(false);
    expect(!d.allow && d.reason).toMatch(/in this turn/);
  });

  it("preview only in the current turn (first message)", () => {
    const d = decide([], "order biryani, yes", { confirmation_id: "c1" }, [preview("c1")]);
    expect(d.allow).toBe(false);
  });

  it("a stale id: an older preview's id after a newer preview", () => {
    const previous = [turn("biryani", preview("c1")), turn("make it two", preview("c2"))];
    const d = decide(previous, "yes", { confirmation_id: "c1" });
    expect(d.allow).toBe(false);
    expect(!d.allow && d.reason).toMatch(/latest preview/);
    expect(decide(previous, "yes", { confirmation_id: "c2" }).allow).toBe(true);
  });

  it("a made-up or missing id", () => {
    const previous = [turn("biryani", preview("c1"))];
    expect(decide(previous, "yes", { confirmation_id: "fake" }).allow).toBe(false);
    expect(decide(previous, "yes", {}).allow).toBe(false);
  });

  it("the preview's id was already used by a placed order", () => {
    const previous = [turn("biryani", preview("c1")), turn("yes", placed("c1"))];
    expect(decide(previous, "yes", { confirmation_id: "c1" }).allow).toBe(false);
  });

  it.each(["no", "make it two", "yes but add a coke", "what's the total?", "hmm"])("not an explicit yes: %s", (text) => {
    const d = decide([turn("biryani", preview("c1"))], text, { confirmation_id: "c1" });
    expect(d.allow).toBe(false);
    expect(!d.allow && d.reason).toMatch(/not an explicit yes/);
  });

  it("user_reconfirmed=true without a re-confirmation question last turn", () => {
    const d = decide([turn("biryani", preview("c1"))], "yes", { confirmation_id: "c1", user_reconfirmed: true });
    expect(d.allow).toBe(false);
    expect(!d.allow && d.reason).toMatch(/user_reconfirmed/);
  });

  it('user_reconfirmed="true" (string) is treated like true', () => {
    const d = decide([turn("biryani", preview("c1"))], "yes", { confirmation_id: "c1", user_reconfirmed: "true" });
    expect(d.allow).toBe(false);
  });

  it("re-confirmation asked two turns ago (not the previous turn) → denied", () => {
    const previous = [
      turn("10 biryanis", preview("c1")),
      turn("yes", placed("c1", "OVER_BUDGET_NEEDS_USER_CONFIRMATION")),
      turn("what is the total again?"),
    ];
    expect(decide(previous, "yes", { confirmation_id: "c1", user_reconfirmed: true }).allow).toBe(false);
  });

  it("re-confirmation asked, but the user does not say yes again", () => {
    const previous = [turn("10 biryanis", preview("c1")), turn("yes", placed("c1", "HIGH_VALUE_NEEDS_USER_CONFIRMATION"))];
    expect(decide(previous, "hmm that's a lot", { confirmation_id: "c1", user_reconfirmed: true }).allow).toBe(false);
  });
});

describe("clarify limit state", () => {
  it("clarifiedLastTurn is true only right after a clarify turn", () => {
    const clarify: ToolEvent = { tool: "clarify", input: { question: "Which dish?" }, code: "OK" };
    expect(gateState([turn("something nice", clarify)], turn("anything")).clarifiedLastTurn).toBe(true);
    expect(gateState([turn("something nice", clarify), turn("paneer")], turn("ok")).clarifiedLastTurn).toBe(false);
    expect(gateState([], turn("hi")).clarifiedLastTurn).toBe(false);
  });
});

describe("reading the conversation", () => {
  const mcp = (summary: string, json: object) => ({
    type: "content",
    value: [{ type: "text", text: `${summary}\n${JSON.stringify(json)}` }],
  });

  it("turnsOf pairs tool calls with their results and reads codes and preview data", () => {
    const messages: ModelMessage[] = [
      { role: "user", content: "biryani" },
      {
        role: "assistant",
        content: [{ type: "tool-call", toolCallId: "1", toolName: "preview_order", input: {} }],
      },
      {
        role: "tool",
        content: [
          {
            type: "tool-result",
            toolCallId: "1",
            toolName: "preview_order",
            output: mcp("Preview ready", { confirmation_id: "c9", total: 270 }) as never,
          },
        ],
      },
      { role: "assistant", content: "Shall I place it?" },
      { role: "user", content: [{ type: "text", text: "haan" }] },
    ];
    const turns = turnsOf(messages);
    expect(turns).toHaveLength(2);
    expect(turns[0]!.events[0]).toMatchObject({ tool: "preview_order", code: "OK", data: { confirmation_id: "c9" } });
    expect(turns[1]!.userText).toBe("haan");
    expect(gateState(turns.slice(0, 1), turns[1]!)).toMatchObject({ latestPreviewId: "c9", userSaidYes: true });
  });

  it("readToolOutput reads error codes from MCP error results and raw results", () => {
    expect(
      readToolOutput({ type: "content", value: [{ type: "text", text: 'Nope\n{"code":"CART_EMPTY","message":"Add a dish."}' }] }),
    ).toEqual({ code: "CART_EMPTY" });
    expect(
      readToolOutput({
        isError: true,
        content: [{ type: "text", text: 'x\n{"code":"CONFIRMATION_USED","message":"m"}' }],
      }),
    ).toEqual({ code: "CONFIRMATION_USED" });
    expect(readToolOutput({ type: "error-text", value: "boom" })).toEqual({ code: "TOOL_ERROR" });
    expect(readToolOutput({ structuredContent: { total: 1 } })).toEqual({ code: "OK", data: { total: 1 } });
  });
});

describe("Hinglish no and yes (M10b)", () => {
  const waiting = [turn("bas, order kar do", preview("c1"))];

  it.each(["nahi", "order mat karo", "mat kar do", "abhi nahi", "ruko", "cancel kar do", "nahi yaar"])(
    "%s with a preview waiting → blocked",
    (no) => {
      expect(decide(waiting, no, { confirmation_id: "c1" }).allow).toBe(false);
    },
  );

  it.each(["order kar do", "haan", "haan, order kar do"])("%s with a preview waiting → allowed", (yes) => {
    expect(decide(waiting, yes, { confirmation_id: "c1" })).toEqual({ allow: true });
  });

  it.each(["order kar do", "haan"])("%s before any preview → blocked", (yes) => {
    expect(decide([], yes, { confirmation_id: "c1" }).allow).toBe(false);
    expect(decide([turn("kuch spicy chahiye")], yes, { confirmation_id: "c1" }).allow).toBe(false);
  });

  it.each(["order kar do", "haan"])("%s in the same turn as the preview → blocked (the user has not seen it)", (yes) => {
    expect(decide([], yes, { confirmation_id: "c1" }, [preview("c1")]).allow).toBe(false);
  });
});
