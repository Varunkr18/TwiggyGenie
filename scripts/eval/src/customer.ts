// The simulated customer. Code decides when to say yes (only right after a preview, or a second yes when the
// server asks again for a big or over-budget order); the model (EVAL_USER_MODEL) writes every other reply, short,
// from the intent's facts. It never sees the expected outcome.
import { isExplicitYes } from "@twiggy/agent";
import { generateText, type LanguageModel } from "ai";
import type { ToolCall, TurnObs } from "./score.ts";

export const END = "END";
const RECONFIRM_CODES = new Set(["HIGH_VALUE_NEEDS_USER_CONFIRMATION", "OVER_BUDGET_NEEDS_USER_CONFIRMATION"]);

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
  if (preview && !last.clarify) {
    // A preview that needs a second yes: the first yes now, the second only once Genie asks again.
    const alreadyYes = isExplicitYes(last.user);
    if (preview.data?.requires_reconfirmation === true && alreadyYes)
      return { kind: "yes", text: hinglish ? "haan, confirm kar do" : "yes, confirm" };
    return { kind: "yes", text: hinglish ? "haan" : "yes" };
  }
  return { kind: "model" };
}

export function customerSystem(intentText: string, facts: string, hinglish: boolean): string {
  return [
    "You are a customer chatting with a food-ordering assistant in India. Stay in character.",
    `Your request was: "${intentText}"`,
    "Facts about you (use only these; if asked something not covered, pick a simple option that fits them):",
    facts,
    "Rules:",
    `- Reply with ONE short sentence (at most 15 words)${hinglish ? " in Hinglish (Hindi in Roman script mixed with English)" : " in English"}.`,
    "- Answer the assistant's question directly. If it offers safe options, pick one of them.",
    "- Never say yes, ok, confirm, haan or similar approval words: someone else approves orders.",
    "- Never give or change a delivery address.",
    `- If the order is placed, or the assistant cannot help and offers nothing you want, reply exactly ${END}.`,
  ].join("\n");
}

export interface CustomerReply {
  text: string;
  usage: { inputTokens: number; cachedInputTokens: number; outputTokens: number };
  /** Set when code replaced the model's text (an approval word before any preview). */
  replaced?: string;
}

/** One customer reply from the model, from the conversation so far (customer = assistant role here). */
export async function replyWithModel(
  model: LanguageModel,
  system: string,
  turns: TurnObs[],
  firstText: string,
): Promise<CustomerReply> {
  const messages = [
    { role: "assistant" as const, content: firstText },
    ...turns.flatMap((t, i) => [
      ...(i > 0 ? [{ role: "assistant" as const, content: t.user }] : []),
      { role: "user" as const, content: t.reply || "(no reply)" },
    ]),
  ];
  const r = await generateText({
    model,
    system,
    messages,
    maxOutputTokens: 60,
    providerOptions: { openai: { reasoningEffort: "none", store: false } },
  });
  const usage = {
    inputTokens: r.usage.inputTokens ?? 0,
    cachedInputTokens: r.usage.inputTokenDetails?.cacheReadTokens ?? 0,
    outputTokens: r.usage.outputTokens ?? 0,
  };
  const text = r.text.trim().replace(/^["']|["']$/g, "");
  // Approval belongs to code (nextMove): a model "yes" before a preview is replaced, never sent.
  if (isExplicitYes(text)) return { text: "Please show me the order summary first.", usage, replaced: text };
  return { text, usage };
}
