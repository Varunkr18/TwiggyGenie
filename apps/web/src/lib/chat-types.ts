// The chat's UI message type, shared by the /api/chat route and the chat page.
import type { UIMessage } from "ai";

/** A friendly notice in place of a reply: a chat limit, the daily cap, OpenAI out of credit, or an error. */
export interface ChatNotice {
  kind: "rate_limit" | "daily_cap" | "resting" | "error";
  text: string;
}

/** Sent as each tool call ends: its result code and duration (the card shows them). */
export interface ToolEnd {
  name: string;
  code: string;
  ms: number;
  blocked: boolean;
  summary?: string;
}

/** Sent when a turn ends: where the time went (for the latency check), and the tool count. */
export interface TurnInfo {
  firstTextAtMs: number | null;
  firstEventAtMs: number | null;
  totalMs: number;
  modelCalls: { ttftMs: number | null; totalMs: number }[];
}

export type GenieUIMessage = UIMessage<
  never,
  {
    notice: ChatNotice;
    "tool-end": ToolEnd;
    turn: TurnInfo;
  }
>;

/** Tools whose success changes the cart: the cart panel re-fetches after them. */
export const CART_CHANGING_TOOLS = new Set(["add_to_cart", "place_order", "cancel_order"]);

/** What the preview card's buttons send (typing "yes" works too). */
export const YES_PLACE_IT = "Yes, place it";
export const NOT_NOW = "Not now";
/** What the order-placed card's chip sends: track_order without an id tracks the latest order. */
export const TRACK_ORDER = "Track my latest order";

/** The empty chat's quick replies: each sends its text as a message. */
export const QUICK_REPLIES = [
  "🌶️ Spicy under ₹300",
  "🍰 Something sweet",
  "⚡ Fast delivery (under 30 min)",
  "🛒 What's in my cart?",
] as const;
