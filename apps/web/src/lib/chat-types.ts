// The chat's UI message type, shared by the /api/chat route and the chat page.
import type { MealSlot } from "@twiggy/shared";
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
  /** When the user sent it (browser clock, ms): the time under their bubble. */
  { at?: number },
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

/**
 * Chips for the time of day in India (mealSlot in @twiggy/shared), shown before the generic quick replies.
 * Late night points at the night-only kitchens (open 18:00–02:00).
 */
export const TIME_CHIPS: Record<MealSlot, readonly string[]> = {
  breakfast: ["☕ Breakfast: idli, dosa or poha", "🥪 A light breakfast under ₹200"],
  lunch: ["🍛 A filling lunch thali", "🥗 A light lunch under ₹250"],
  snacks: ["🥟 Evening snacks under ₹200", "🍟 Chai-time bites"],
  dinner: ["🍽️ Dinner: biryani or curry", "🍲 Dinner for two under ₹600"],
  late_night: ["🌙 Late-night food from the night kitchens", "🍜 A midnight snack under ₹250"],
};

/** sessionStorage key prefix of the chat history (lib/chat-history.ts). */
export const HISTORY_PREFIX = "genie-chat:";
