// Reads tool parts of a Genie UI message: card status, a short target, and the result data.
import { readToolOutput } from "@twiggy/agent/gate";
import { shortOrderId } from "@twiggy/agent/prompt";
import type { PreviewOutput, SearchOutput } from "@twiggy/shared";
import { getToolOrDynamicToolName, isToolUIPart } from "ai";
import type { GenieUIMessage } from "@/lib/chat-types";

export type GeniePart = GenieUIMessage["parts"][number];
export type ToolPart = Extract<GeniePart, { toolCallId: string }>;
export type CardStatus = "pending" | "running" | "complete" | "error";

export const isToolPart = (p: GeniePart): p is ToolPart => isToolUIPart(p);
export const toolName = (p: ToolPart) => getToolOrDynamicToolName(p);

/** The result's code and data once the call has ended ("OK", an API error code or GATE_BLOCKED). */
export function toolResult(p: ToolPart): { code: string; data?: Record<string, unknown> } | null {
  if (p.state === "output-error") return { code: "TOOL_ERROR" };
  if (p.state !== "output-available") return null;
  return readToolOutput(p.output);
}

/** input-streaming → pending; running until the output arrives; then complete or error by its code. */
export function cardStatus(p: ToolPart): CardStatus {
  if (p.state === "input-streaming") return "pending";
  const r = toolResult(p);
  if (!r) return "running";
  return r.code === "OK" ? "complete" : "error";
}

/** The first line of the result text: the server writes a one-line summary there. */
export function resultSummary(p: ToolPart): string | undefined {
  if (p.state !== "output-available") return undefined;
  const content = (p.output as { content?: { type: string; text?: string }[] } | undefined)?.content;
  const text = content?.find((c) => c.type === "text")?.text;
  return text?.split("\n")[0]?.trim() || undefined;
}

export { shortOrderId };

/** What each step is doing, while it runs. */
const RUNNING: Record<string, string> = {
  search_restaurants: "Searching",
  get_menu: "Reading the menu",
  add_to_cart: "Updating your cart",
  view_cart: "Checking your cart",
  preview_order: "Preparing your order summary",
  place_order: "Placing your order",
  track_order: "Tracking your order",
  cancel_order: "Cancelling your order",
};
export const toolLabel = (name: string) => RUNNING[name] ?? name;

/**
 * The line a person reads for one step: what it is doing, then what it found. Result codes never appear here;
 * they are in the step's details.
 */
export function stepLabel(p: ToolPart): string {
  const name = toolName(p);
  const r = toolResult(p);
  const input = (p.input ?? {}) as Record<string, unknown>;
  if (!r) {
    const target = toolTarget(p);
    return name === "search_restaurants" && target ? `Searching ${target}` : toolLabel(name);
  }
  if (r.code === "GATE_BLOCKED") return "Waiting for your yes";
  if (r.code.endsWith("_NEEDS_USER_CONFIRMATION")) return "Waiting for your second yes";
  if (r.code !== "OK") return `${toolLabel(name)}: needs another try`;
  switch (name) {
    case "search_restaurants": {
      const n = dishesOf(p).length;
      return n ? `Found ${n} ${n === 1 ? "dish" : "dishes"}` : "No matching dishes";
    }
    case "get_menu": {
      const restaurant = (r.data?.restaurant as { name?: string } | undefined)?.name;
      return restaurant ? `Read the ${restaurant} menu` : "Read the menu";
    }
    case "add_to_cart":
      return Number(input.quantity) === 0 ? "Removed from cart" : input.mode === "set" ? "Updated the quantity" : "Added to cart";
    case "view_cart":
      return "Checked your cart";
    case "preview_order":
      return "Order summary ready";
    case "place_order": {
      const id = r.data?.order_id;
      return typeof id === "string" ? `Order ${shortOrderId(id)} placed` : "Order placed";
    }
    case "track_order":
      return "Got your order status";
    case "cancel_order":
      return "Order cancelled";
    default:
      return "Done";
  }
}

/** What the call is about, from its input: the search words, the dish, the order. */
export function toolTarget(p: ToolPart): string | undefined {
  const input = (p.input ?? {}) as Record<string, unknown>;
  const pick = (k: string) => (typeof input[k] === "string" || typeof input[k] === "number" ? String(input[k]) : "");
  switch (toolName(p)) {
    case "search_restaurants": {
      const words = [pick("query"), pick("cuisine")].filter(Boolean).join(", ");
      const price = pick("max_price") ? `under ₹${pick("max_price")}` : "";
      return [words || "anything", price].filter(Boolean).join(" ");
    }
    case "get_menu":
      return pick("restaurant_id") || undefined;
    case "add_to_cart":
      return pick("dish_id") ? `${pick("dish_id")} × ${pick("quantity") || 1}` : undefined;
    case "track_order":
    case "cancel_order":
      return pick("order_id") || "latest order";
    default:
      return undefined;
  }
}

export interface DishCardData {
  dish_id: string;
  name: string;
  price: number;
  spice_level: number;
  veg_type: string;
  eta_minutes: number;
  restaurant: string;
}

/** The dishes a successful search_restaurants returned, with their restaurant's name. */
export function dishesOf(p: ToolPart): DishCardData[] {
  if (toolName(p) !== "search_restaurants") return [];
  const r = toolResult(p);
  if (r?.code !== "OK" || !Array.isArray(r.data?.results)) return [];
  return (r.data.results as SearchOutput["results"]).flatMap((res) =>
    res.matching_dishes.map((d) => ({
      dish_id: d.dish_id,
      name: d.name,
      price: d.price,
      spice_level: d.spice_level,
      veg_type: d.veg_type,
      eta_minutes: d.eta_minutes,
      restaurant: res.name,
    })),
  );
}

/** The preview's data when this part is a successful preview_order. */
export function previewOf(p: ToolPart): PreviewOutput | null {
  if (toolName(p) !== "preview_order") return null;
  const r = toolResult(p);
  return r?.code === "OK" && r.data && typeof r.data.confirmation_id === "string"
    ? (r.data as unknown as PreviewOutput)
    : null;
}

/** The placed order's data when this part is a successful place_order. */
export function placedOf(p: ToolPart): { order_id: string; total: number; eta_minutes: number } | null {
  if (toolName(p) !== "place_order") return null;
  const r = toolResult(p);
  return r?.code === "OK" && r.data && typeof r.data.order_id === "string"
    ? (r.data as { order_id: string; total: number; eta_minutes: number })
    : null;
}

export const formatMs = (ms: number) => (ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`);
