import type { ModelMessage } from "ai";
import { beforeEach, describe, expect, it } from "vitest";
import { createGenie, resetToolListCache, type McpConnection } from "./genie.ts";
import { mockGenieModel, searchInputFor } from "./mock-genie.ts";

/** A fake API with one dish, previews and orders. */
function fakeApi(overBudget = false) {
  const placed: Record<string, unknown>[] = [];
  const adds: Record<string, unknown>[] = [];
  let cart: { dish_id: string; name: string; qty: number }[] = [];
  let previews = 0;
  const data = (name: string, args: Record<string, unknown>): Record<string, unknown> => {
    switch (name) {
      case "search_restaurants":
        return {
          results: [
            { restaurant_id: "R017", name: "Masala Kitchen 17", matching_dishes: [{ dish_id: "D0412", name: "Kadai Paneer", price: 228 }] },
          ],
        };
      case "add_to_cart": {
        adds.push(args);
        const qty = Number(args.quantity ?? 1);
        const found = cart.find((i) => i.dish_id === args.dish_id);
        if (found) found.qty = args.mode === "set" ? qty : found.qty + qty;
        else cart.push({ dish_id: String(args.dish_id), name: "Kadai Paneer", qty });
        cart = cart.filter((i) => i.qty > 0);
        return { items: cart, total: 228 * cart.reduce((n, i) => n + i.qty, 0) };
      }
      case "preview_order":
        previews += 1;
        return {
          confirmation_id: `c${previews}`,
          items: [{ name: "Kadai Paneer", qty: 1 }],
          total: 258,
          eta_minutes: 21,
          delivery_address: { address_text: "Pune city centre" },
        };
      case "place_order":
        placed.push(args);
        cart = [];
        return { order_id: "3a3289f1-0c2b", status: "PLACED", total: 258, eta_minutes: 21 };
      default:
        return { user_context: { city: "Pune" }, items: cart, total: 228 };
    }
  };
  const conn: McpConnection = {
    async listTools() {
      return ["search_restaurants", "add_to_cart", "view_cart", "preview_order", "place_order"].map((n) => ({
        name: n,
        inputSchema: { type: "object", properties: {}, additionalProperties: true },
      }));
    },
    async callTool(name, args) {
      if (name === "place_order" && overBudget && args.user_reconfirmed !== true) {
        const e = { code: "OVER_BUDGET_NEEDS_USER_CONFIRMATION", message: "The total ₹258 is over the user's budget of ₹200. Tell the user, ask again and get a second explicit yes, then call place_order with the same confirmation_id and user_reconfirmed=true." };
        return { isError: true, content: [{ type: "text", text: `${e.message}\n${JSON.stringify(e)}` }] };
      }
      const d = data(name, args);
      return { content: [{ type: "text", text: `${name}\n${JSON.stringify(d)}` }], structuredContent: d };
    },
    async close() {},
  };
  return { conn, placed, adds };
}

beforeEach(() => resetToolListCache());

async function run(texts: string[], overBudget = false) {
  const api = fakeApi(overBudget);
  const genie = createGenie({ mcpUrl: "mock", token: "t", model: mockGenieModel(0), connect: async () => api.conn });
  const messages: ModelMessage[] = [];
  const replies: string[] = [];
  const tools: string[][] = [];
  for (const text of texts) {
    messages.push({ role: "user", content: text });
    const r = await genie.runTurn(messages);
    messages.push(...r.responseMessages);
    replies.push(r.reply);
    tools.push(r.toolCalls.map((c) => `${c.name}:${c.code}`));
  }
  return { replies, tools, placed: api.placed, adds: api.adds };
}

describe("GENIE_MOCK script", () => {
  it("food request → search only; Add → added, no preview; 'place the order' → preview; 'Yes, place it' → placed", async () => {
    const { replies, tools, placed } = await run(["paneer", "Add Kadai Paneer (D0412)", "place the order", "Yes, place it"]);
    expect(tools[0]).toEqual(["search_restaurants:OK"]);
    expect(replies[0]).toMatch(/Tap Add/);
    expect(tools[1]).toEqual(["add_to_cart:OK"]);
    expect(replies[1]).toMatch(/Anything else, or shall I place the order\?/);
    expect(tools[2]).toEqual(["preview_order:OK"]);
    expect(replies[2]).toMatch(/Here's your order\. Shall I place it\?/);
    expect(tools[3]).toEqual(["place_order:OK"]);
    expect(placed).toEqual([{ confirmation_id: "c1" }]);
    expect(replies[3]).toMatch(/Order #3A3289 is placed! It should reach you in about 21 minutes/);
  });

  it("'order X' → search, add and preview in one turn", async () => {
    const { tools } = await run(["order paneer"]);
    expect(tools[0]).toEqual(["search_restaurants:OK", "add_to_cart:OK", "preview_order:OK"]);
  });

  it("'make it two' with one item in the cart → add_to_cart mode set, no clarify", async () => {
    const { tools, adds } = await run(["Add Kadai Paneer (D0412)", "make it two"]);
    expect(tools[1]).toEqual(["add_to_cart:OK"]);
    expect(adds[1]).toEqual({ dish_id: "D0412", quantity: 2, mode: "set" });
  });

  it("'make it two' with an empty cart → clarify", async () => {
    const { tools } = await run(["make it two"]);
    expect(tools[0]).toEqual(["clarify:OK"]);
  });

  it("'Not now' after a preview → nothing placed", async () => {
    const { tools, placed, replies } = await run(["order paneer", "Not now"]);
    expect(tools[1]).toEqual([]);
    expect(placed).toHaveLength(0);
    expect(replies[1]).toMatch(/won't place/);
  });

  it("over budget: first yes is refused by the API, the second yes places it with user_reconfirmed", async () => {
    const { tools, placed, replies } = await run(["order paneer", "yes", "yes"], true);
    expect(tools[1]).toEqual(["place_order:OVER_BUDGET_NEEDS_USER_CONFIRMATION"]);
    expect(replies[1]).toMatch(/over the user's budget of ₹200\. Say yes again/);
    expect(tools[2]).toEqual(["place_order:OK"]);
    expect(placed).toEqual([{ confirmation_id: "c1", user_reconfirmed: true }]);
  });

  it("the usual chip's message → a search for that dish only (nothing added, nothing placed)", async () => {
    const { tools, adds, placed } = await run(["Get me my usual: Kadai Paneer from Masala Kitchen 17"]);
    expect(tools[0]).toEqual(["search_restaurants:OK"]);
    expect(adds).toHaveLength(0);
    expect(placed).toHaveLength(0);
  });

  it("vague → clarify", async () => {
    const { tools, replies } = await run(["something nice"]);
    expect(tools[0]).toEqual(["clarify:OK"]);
    expect(replies[0]).toMatch(/\?$/);
  });
});

describe("searchInputFor (quick replies)", () => {
  it.each([
    ["🌶️ Spicy under ₹300", { limit: 3, query: "Spicy", max_price: 300 }],
    ["🍰 Something sweet", { limit: 3, cuisine: "Desserts" }],
    ["⚡ Fast delivery (under 30 min)", { limit: 3, max_eta_minutes: 30 }],
    ["order paneer", { limit: 3, query: "paneer" }],
  ])("%s", (text, expected) => {
    expect(searchInputFor(text)).toEqual(expected);
  });
});
