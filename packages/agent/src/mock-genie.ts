// GENIE_MOCK=1: a deterministic stand-in for the real model (Playwright, CI, local UI work). It drives the same
// tools, gate and UI as the real Genie, never calls OpenAI, and costs nothing. It follows the same flow as the prompt:
//
// - A food request → "Let me look for …" + search → "Here are a few picks…" (the UI shows dish cards).
// - "Add <dish> (D0001)" → add_to_cart → "Done! … Anything else, or shall I place the order?" (no preview yet).
// - "make it two" with one item in the cart (CART HINT) → add_to_cart mode "set"; otherwise clarify.
// - A checkout signal ("place the order", "that's all", "bas") → preview_order → "Here's your order. Shall I place it?"
// - "order X" → search, add the first dish and preview in one turn.
// - A yes → place_order with the latest preview id; over budget / high value → "say yes again" → user_reconfirmed.
//   "no" / "not now" → don't place. "Get me my usual: <dish> from <restaurant>" → search for that dish. Vague ("something nice", "hi") → clarify. "cart" → view_cart. "track" → track_order.
import type { LanguageModelV4Prompt } from "@ai-sdk/provider";
import { scriptedModel, type MockCall, type MockStep } from "./mock.ts";
import { RECONFIRM_CODES } from "./gate.ts";
import { isExplicitYes } from "./yes.ts";

type Msg = LanguageModelV4Prompt[number];

function textOf(m: Msg | undefined): string {
  if (!m) return "";
  if (typeof m.content === "string") return m.content;
  return (m.content as { type: string; text?: string }[])
    .filter((p) => p.type === "text" && typeof p.text === "string")
    .map((p) => p.text)
    .join(" ");
}

/** The JSON on the last line of a tool result's text ("summary\n{json}"), or null. */
function resultJson(output: unknown): Record<string, unknown> | null {
  const o = output as { type?: string; value?: unknown } | undefined;
  const text = typeof o?.value === "string" ? o.value : "";
  try {
    return JSON.parse(text.split("\n").at(-1) ?? "") as Record<string, unknown>;
  } catch {
    return null;
  }
}

function lastToolResult(m: Msg): { toolName: string; output: unknown } | null {
  if (m.role !== "tool") return null;
  const parts = (m.content as { type: string; toolName?: string; output?: unknown }[]).filter(
    (p) => p.type === "tool-result",
  );
  const part = parts.at(-1);
  return part ? { toolName: String(part.toolName), output: part.output } : null;
}

const RECONFIRM = new Set<string>(RECONFIRM_CODES);
const rupees = (n: unknown) => (typeof n === "number" ? `₹${n}` : "");
const shortId = (id: unknown) => `#${String(id).replace(/[^a-z0-9]/gi, "").slice(0, 6).toUpperCase()}`;

const CHECKOUT = /\b(place (the|my) order|checkout|check out|order it|that'?s all|that is all|done|bas)\b/i;
const NUMBERS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, ten: 10 };

/** The latest user message's text, from anywhere in the prompt. */
function lastUserText(prompt: LanguageModelV4Prompt): string {
  return textOf([...prompt].reverse().find((m) => m.role === "user")).trim();
}

/** A food request as search input: "🌶️ Spicy under ₹300" → { query: "Spicy", max_price: 300 }. */
export function searchInputFor(text: string): Record<string, unknown> {
  let rest = text.replace(/^[^\p{L}\p{N}]+/u, "").replace(/^(order|i want|get me|find|show me)\s+/i, "");
  const input: Record<string, unknown> = { limit: 3 };
  const eta = /under\s+(\d+)\s*min/i.exec(rest);
  if (eta) {
    input.max_eta_minutes = Number(eta[1]);
    rest = rest.replace(eta[0], "");
  }
  const price = /under\s+₹?\s*(\d+)/i.exec(rest);
  if (price) {
    input.max_price = Number(price[1]);
    rest = rest.replace(price[0], "");
  }
  if (/\bsweet\b/i.test(rest)) {
    input.cuisine = "Desserts";
    rest = "";
  }
  const query = rest
    .replace(/\b(something|fast delivery|delivery)\b/gi, "")
    .replace(/[()]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
  if (query) input.query = query;
  return input;
}

/** What the mock Genie does next, from the prompt it was given. */
export function mockGenieStep(call: MockCall): MockStep {
  const prompt = call.prompt;
  const system = textOf(prompt.find((m) => m.role === "system"));
  const previewId = /Latest preview confirmation_id: (\S+)/.exec(system)?.[1];
  const oneItem = /CART HINT: Cart has one item: .+ \((D\d{4})\), qty/.exec(system)?.[1];
  const last = prompt.at(-1);
  const toolNames = new Set((call.tools ?? []).map((t) => t.name));
  const userText = lastUserText(prompt);
  const isOrderRequest = /^order\s/i.test(userText);

  const result = last ? lastToolResult(last) : null;
  if (result) {
    const json = resultJson(result.output);
    const failed = typeof json?.code === "string" && typeof json?.message === "string";
    if (failed && result.toolName === "place_order" && RECONFIRM.has(String(json?.code)))
      return { text: `Heads up: ${String(json?.message).replace(/^[A-Z_]+:\s*/, "").split(". Tell the user")[0]}. Say yes again to place it anyway.` };
    if (failed) return { text: `Sorry, that didn't work: ${String(json?.message)}` };
    switch (result.toolName) {
      case "search_restaurants": {
        const results = (json?.results ?? []) as { name: string; matching_dishes: { dish_id: string; name: string; price: number }[] }[];
        const dish = results.flatMap((r) => r.matching_dishes.map((d) => ({ ...d, restaurant: r.name })))[0];
        if (!dish) return { text: "Sorry, I couldn't find anything that fits your profile. Want to try another dish?" };
        if (isOrderRequest)
          return {
            text: `Found ${dish.name} at ${dish.restaurant} for ${rupees(dish.price)}.`,
            toolCalls: [{ toolName: "add_to_cart", input: { dish_id: dish.dish_id, quantity: 1 } }],
          };
        return { text: "Here are a few picks I found. Tap Add on one you like 😊" };
      }
      case "add_to_cart": {
        if (isOrderRequest) return { toolCalls: [{ toolName: "preview_order", input: {} }] };
        const items = (json?.items ?? []) as { name: string; qty: number }[];
        const item = items.at(-1);
        const what = item ? `${item.qty} × ${item.name} in your cart` : "your cart is updated";
        return { text: `Done! ${what}. Anything else, or shall I place the order?` };
      }
      case "view_cart": {
        const items = (json?.items ?? []) as { name: string; qty: number }[];
        if (!items.length) return { text: "Your cart is empty. Want me to find something tasty?" };
        return { text: `You have ${items.map((i) => `${i.qty} × ${i.name}`).join(", ")}, ${rupees(json?.total)} in total. Shall I place the order?` };
      }
      case "preview_order":
        return { text: "Here's your order. Shall I place it?" };
      case "place_order":
        return { text: `Order ${shortId(json?.order_id)} is placed! It should reach you in about ${String(json?.eta_minutes)} minutes. Enjoy your meal 😊` };
      case "track_order":
        return { text: `Your order is ${String(json?.status ?? "on its way").toLowerCase().replace(/_/g, " ")}.` };
      default:
        return { text: "Done." };
    }
  }

  // A second yes after place_order asked for one (over budget / high value): place it with user_reconfirmed.
  const previous = prompt.slice(0, -1).filter((m) => m.role === "tool").at(-1);
  const prevResult = previous ? lastToolResult(previous) : null;
  const askedAgain = prevResult?.toolName === "place_order" && RECONFIRM.has(String(resultJson(prevResult.output)?.code));
  if (isExplicitYes(userText) && previewId && askedAgain)
    return {
      text: "Placing it now…",
      toolCalls: [{ toolName: "place_order", input: { confirmation_id: previewId, user_reconfirmed: true } }],
    };
  if (isExplicitYes(userText) && previewId)
    return {
      text: "Placing your order…",
      toolCalls: [{ toolName: "place_order", input: { confirmation_id: previewId } }],
    };
  if (/^(no|not now|nahi|nope|cancel)\b/i.test(userText)) return { text: "Okay, I won't place it. Anything else?" };
  const add = /^add\b.*\((D\d{4})\)/i.exec(userText);
  if (add) return { text: "Adding it…", toolCalls: [{ toolName: "add_to_cart", input: { dish_id: add[1], quantity: 1 } }] };
  const makeIt = /\bmake it (\w+)/i.exec(userText);
  if (makeIt) {
    const qty = Number(makeIt[1]) || NUMBERS[makeIt[1]!.toLowerCase()] || 0;
    if (oneItem && qty > 0)
      return { toolCalls: [{ toolName: "add_to_cart", input: { dish_id: oneItem, quantity: qty, mode: "set" } }] };
    if (toolNames.has("clarify"))
      return { toolCalls: [{ toolName: "clarify", input: { question: "Happy to! Which dish should I change?" } }] };
  }
  if (CHECKOUT.test(userText) && !/\bcart\b/i.test(userText))
    return { text: "Let me get your order summary…", toolCalls: [{ toolName: "preview_order", input: {} }] };
  if (/\bcart\b/i.test(userText)) return { toolCalls: [{ toolName: "view_cart", input: {} }] };
  if (/\btrack\b/i.test(userText)) return { toolCalls: [{ toolName: "track_order", input: {} }] };
  if (toolNames.has("clarify") && (/^(hi|hello|hey)\b/i.test(userText) || /something nice/i.test(userText) || userText.length < 3))
    return { toolCalls: [{ toolName: "clarify", input: { question: "Sure! Any dish or cuisine in mind, and a budget?" } }] };
  const usual = /\bmy usual:?\s*(.+?)\s+from\s+(.+)$/i.exec(userText);
  if (usual)
    return {
      text: `Your usual, coming up! Let me find ${usual[1]}…`,
      toolCalls: [{ toolName: "search_restaurants", input: { query: usual[1]!.slice(0, 60), limit: 3 } }],
    };
  const input = searchInputFor(userText);
  const what = typeof input.query === "string" ? input.query : "something good";
  return {
    text: `Let me look for ${what}…`,
    toolCalls: [{ toolName: "search_restaurants", input }],
  };
}

/** The mock model for GENIE_MOCK=1. Each step waits `delayMs` so the UI shows its thinking/spinner states. */
export function mockGenieModel(delayMs = 150) {
  return scriptedModel((call) => mockGenieStep(call), delayMs);
}
