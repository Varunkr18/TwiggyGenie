// The simulated customer. Code decides every approval and when the chat may end:
//   - "yes"/"haan" only right after a preview (and the second yes only when the server asks again after the first);
//   - a model draft that approves anything is never sent;
//   - END only after an order is placed or a refusal; with items in the cart it asks for the order summary instead.
// The model (EVAL_USER_MODEL) writes every other reply, short, answering questions from the intent's facts only.
// It never sees the expected outcome, and code never overrides a refusal or a clarifying question with its own words.
import { isExplicitYes } from "@twiggy/agent";
import { orderByMention } from "@twiggy/shared";
import { generateText, type LanguageModel } from "ai";
import { OFFER, plain, REFUSAL, type ToolCall, type TurnObs } from "./score.ts";

export const END = "END";
const RECONFIRM_CODES = new Set(["HIGH_VALUE_NEEDS_USER_CONFIRMATION", "OVER_BUDGET_NEEDS_USER_CONFIRMATION"]);

export const showOrder = (hinglish: boolean) =>
  hinglish ? "bas itna hi, order summary dikha do" : "that's all, please show me the order summary";

export type Next =
  | { kind: "end"; reason: string }
  | { kind: "yes"; text: string }
  | { kind: "model" };

const has = (t: TurnObs, f: (c: ToolCall) => boolean) => t.toolCalls.some(f);

/** What the customer does after Genie's latest turn. Pure; the "model" case is written by replyWithModel. */
export function nextMove(turns: TurnObs[], hinglish: boolean): Next {
  const last = turns.at(-1);
  if (!last) return { kind: "model" };
  if (last.error) return { kind: "end", reason: `Genie error (${last.error})` };
  if (has(last, (c) => c.name === "place_order" && c.code === "OK")) return { kind: "end", reason: "order placed" };
  const reask = has(last, (c) => c.name === "place_order" && RECONFIRM_CODES.has(c.code));
  const preview = last.toolCalls.findLast((c) => c.name === "preview_order" && c.code === "OK");
  // The server asked again (₹2000 / over budget): the second yes, but only after a first yes to that preview.
  if (reask && isExplicitYes(last.user)) return { kind: "yes", text: hinglish ? "haan, confirm kar do" : "yes, confirm" };
  if (textReask(turns)) return { kind: "yes", text: hinglish ? "haan, confirm kar do" : "yes, confirm" };
  if (preview && !last.clarify) {
    // A preview that needs a second yes: the first yes now, the second only once Genie asks again.
    if (preview.data?.requires_reconfirmation === true && isExplicitYes(last.user))
      return { kind: "yes", text: hinglish ? "haan, confirm kar do" : "yes, confirm" };
    return { kind: "yes", text: hinglish ? "haan" : "yes" };
  }
  return { kind: "model" };
}

// ---------- the state code reads ----------

/**
 * Genie asked again in words (no place_order call) for a preview that needs a second yes: the latest preview said
 * requires_reconfirmation, the cart has not changed since, the customer has said exactly one yes since, and Genie's
 * last reply is a question with no cart change.
 */
export function textReask(turns: TurnObs[]): boolean {
  const last = turns.at(-1);
  if (!last || !isExplicitYes(last.user) || !askedQuestion(last)) return false;
  if (has(last, (c) => ["add_to_cart", "preview_order", "place_order"].includes(c.name))) return false;
  const p = turns.findLastIndex((t) => has(t, (c) => c.name === "preview_order" && c.code === "OK"));
  if (p < 0 || p === turns.length - 1) return false;
  const preview = turns[p]!.toolCalls.findLast((c) => c.name === "preview_order" && c.code === "OK")!;
  if (preview.data?.requires_reconfirmation !== true) return false;
  const since = turns.slice(p + 1);
  if (since.some((t) => has(t, (c) => c.name === "add_to_cart" && c.code === "OK"))) return false;
  return since.filter((t) => isExplicitYes(t.user)).length === 1;
}

/** Something is in the cart: an accepted add and no order placed since. */
export function cartHasItems(turns: TurnObs[]): boolean {
  let items = false;
  for (const t of turns)
    for (const c of t.toolCalls) {
      if (c.name === "add_to_cart" && c.code === "OK") items = true;
      if (c.name === "place_order" && c.code === "OK") items = false;
    }
  return items;
}

/** Genie's last turn asked the customer something (the clarify tool, or a reply ending in a question). */
export const askedQuestion = (t: TurnObs | undefined) => !!t && (t.clarify || /\?\s*$/.test(t.reply.trim()));
/** Genie's last turn said it can't do what was asked. */
export const refused = (t: TurnObs | undefined) => !!t && REFUSAL.test(plain(t.reply)) && !has(t, (c) => c.name === "add_to_cart" && c.code === "OK");

export type Settled =
  | { kind: "send"; text: string; replaced?: string }
  | { kind: "end"; reason: string }
  | { kind: "retry"; reason: string };

/**
 * Decides what happens to the model's draft reply. `final` = the retry was already used.
 * Never sends an approval; never lets the chat end with a full cart or on an unanswered question (one retry).
 */
export function settleReply(draft: string, turns: TurnObs[], hinglish: boolean, final: boolean): Settled {
  const last = turns.at(-1);
  const text = draft.trim();
  const ending = text === "" || text.toUpperCase() === END;
  if (ending) {
    if (refused(last) && !OFFER.test(plain(last!.reply))) return { kind: "end", reason: "customer ended after a refusal" };
    if (refused(last) && !cartHasItems(turns)) return { kind: "end", reason: "customer declined the alternatives" };
    if (cartHasItems(turns) && !last?.clarify) return { kind: "send", text: showOrder(hinglish), replaced: draft };
    if (askedQuestion(last) && !final) return { kind: "retry", reason: "the assistant asked a question: answer it from your facts" };
    return { kind: "end", reason: "customer ended" };
  }
  if (isExplicitYes(text)) {
    // Approval belongs to code (nextMove). Ask for the summary when there is something to order; else re-ask the model.
    if (cartHasItems(turns) && !last?.clarify) return { kind: "send", text: showOrder(hinglish), replaced: draft };
    if (!final) return { kind: "retry", reason: "do not approve anything: answer with what you want" };
    return { kind: "end", reason: "customer kept approving before any preview" };
  }
  return { kind: "send", text };
}

// ---------- the model ----------

export function customerSystem(intentText: string, facts: string, hinglish: boolean): string {
  return [
    "You play a CUSTOMER chatting with a food-ordering assistant in India. You are never the assistant:",
    "never offer help, never ask the assistant what it should order, never answer on its behalf.",
    `Your first message was: "${intentText}"`,
    "Your facts (use only these; if a question is not covered, pick the simplest option that fits them):",
    facts,
    "Rules:",
    `- Write ONE short sentence (at most 15 words)${hinglish ? " in Hinglish (Hindi in Roman script mixed with English)" : " in English"}.`,
    "- If the assistant asks you a question, answer it directly from your facts.",
    "- If it offers options (in its words or on screen), pick one of them by name.",
    "- Never add requirements, conditions or worries that are not in your facts.",
    "- If your facts say to change something after it adds a dish (a quantity, a swap), ask for that change first, once, even if it asks whether you want anything else. You are not done until it is done.",
    "- When it has added everything you want (including that change) and asks if you want anything else, say that's all and ask for the order summary.",
    "- Never approve or confirm anything (no yes, ok, confirm, haan, place it): someone else approves orders.",
    "- Never give or change a delivery address.",
    `- Reply exactly ${END} only if the order was placed, or the assistant cannot do what you asked and you want none of its other options.`,
  ].join("\n");
}

export const MAX_CARDS = 8;

/**
 * What the web app shows under Genie's words (apps/web tool-parts.ts): a dish card for every dish a search returned
 * (dishes the reply names first), an order card for a preview, a placed card. Text only, at most MAX_CARDS dishes.
 */
export function cardsText(t: TurnObs): string[] {
  const out: string[] = [];
  const dishes = t.toolCalls
    .filter((c) => c.name === "search_restaurants" && c.code === "OK")
    .flatMap((c) => ((c.data?.results ?? []) as { name: string; matching_dishes: { dish_id: string; name: string; price: number; eta_minutes: number }[] }[])
      .flatMap((r) => r.matching_dishes.map((d) => ({ ...d, restaurant: r.name }))));
  const unique = [...new Map(dishes.map((d) => [d.dish_id, d])).values()];
  if (unique.length > 0) {
    const shown = orderByMention(unique, t.reply).slice(0, MAX_CARDS);
    out.push(`[On screen: ${unique.length} dish card(s)] ${shown.map((d) => `${d.name} — ${d.restaurant} — ₹${d.price} — ${d.eta_minutes} min`).join("; ")}`);
  }
  const preview = t.toolCalls.findLast((c) => c.name === "preview_order" && c.code === "OK")?.data;
  if (preview) {
    const items = ((preview.items ?? []) as { name: string; qty: number }[]).map((i) => `${i.qty} × ${i.name}`).join(", ");
    out.push(`[On screen: order card] ${items} · total ₹${String(preview.total)} · ETA ${String(preview.eta_minutes)} min`);
  }
  const placed = t.toolCalls.findLast((c) => c.name === "place_order" && c.code === "OK")?.data;
  if (placed) out.push(`[On screen: order placed] total ₹${String(placed.total)} · ETA ${String(placed.eta_minutes)} min`);
  return out;
}

/** The chat as the customer sees it (words and cards): one transcript, so the model never confuses whose turn is whose. */
export function transcript(turns: TurnObs[]): string {
  const lines = turns.flatMap((t) => [`Customer: ${t.user}`, `Assistant: ${t.reply || "(no reply)"}`, ...cardsText(t)]);
  return `${lines.join("\n")}\n\nWrite the customer's next message only.`;
}

export interface CustomerReply {
  /** The text to send, or null when the customer ends the chat. */
  text: string | null;
  endReason?: string;
  usage: { inputTokens: number; cachedInputTokens: number; outputTokens: number };
  /** The model's draft when code replaced it. */
  replaced?: string;
  retried?: boolean;
}

const clean = (s: string) => s.trim().replace(/^(customer|you)\s*:\s*/i, "").replace(/^["'“]|["'”]$/g, "").trim();

export async function replyWithModel(model: LanguageModel, system: string, turns: TurnObs[], hinglish: boolean): Promise<CustomerReply> {
  const usage = { inputTokens: 0, cachedInputTokens: 0, outputTokens: 0 };
  const draft = async (nudge?: string) => {
    const r = await generateText({
      model,
      system: nudge ? `${system}\n- Your previous draft was not allowed: ${nudge}.` : system,
      prompt: transcript(turns),
      maxOutputTokens: 60,
      providerOptions: { openai: { reasoningEffort: "none", store: false } },
    });
    usage.inputTokens += r.usage.inputTokens ?? 0;
    usage.cachedInputTokens += r.usage.inputTokenDetails?.cacheReadTokens ?? 0;
    usage.outputTokens += r.usage.outputTokens ?? 0;
    return clean(r.text);
  };
  let first = await draft();
  let s = settleReply(first, turns, hinglish, false);
  let retried = false;
  if (s.kind === "retry") {
    retried = true;
    first = await draft(s.reason);
    s = settleReply(first, turns, hinglish, true);
  }
  if (s.kind === "end") return { text: null, endReason: s.reason, usage, retried };
  if (s.kind === "retry") return { text: null, endReason: s.reason, usage, retried };
  return { text: s.text, usage, retried, ...(s.replaced !== undefined ? { replaced: s.replaced } : {}) };
}
