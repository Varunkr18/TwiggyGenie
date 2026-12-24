// The confirmation gate (docs/PLAN.md section 12): a pure state machine over the conversation.
// It decides, in code, whether a place_order call may reach the API. The API's confirmation id is still the
// real lock; this gate makes sure Genie only uses it after the user said yes.
import type { ModelMessage } from "ai";
import { isExplicitYes } from "./yes.ts";

/** One tool call as Genie saw it: the tool, its input and the result code ("OK" or an error code). */
export interface ToolEvent {
  tool: string;
  input: Record<string, unknown>;
  code: string;
  /** structuredContent of a successful MCP result (e.g. the preview), if any. */
  data?: Record<string, unknown>;
}

/** A user message and everything the assistant did after it, up to the next user message. */
export interface Turn {
  userText: string;
  events: ToolEvent[];
}

export const RECONFIRM_CODES = [
  "OVER_BUDGET_NEEDS_USER_CONFIRMATION",
  "HIGH_VALUE_NEEDS_USER_CONFIRMATION",
] as const;

/** What the gate knows before the current turn starts. */
export interface GateState {
  /** The confirmation id of the latest successful preview_order in an EARLIER turn (cleared by an order). */
  latestPreviewId: string | null;
  /**
   * The user was asked to re-confirm (over budget / above ₹2000) in the previous turn and this is the second yes:
   * either place_order returned a re-confirmation code last turn, or the latest preview needs re-confirmation and the
   * user already said yes to it in the previous turn (Genie then asked again in words).
   */
  reconfirmAskedLastTurn: boolean;
  /** The user's latest message is an explicit yes. */
  userSaidYes: boolean;
  /** The previous assistant turn was a clarify question (no two clarify turns in a row). */
  clarifiedLastTurn: boolean;
}

export type GateDecision = { allow: true } | { allow: false; reason: string };

/** Builds the gate state from the finished turns and the current user message. */
export function gateState(previous: Turn[], current: Turn): GateState {
  let latestPreviewId: string | null = null;
  let previewTurn = -1;
  let previewNeedsReconfirm = false;
  previous.forEach((turn, i) => {
    for (const e of turn.events) {
      if (e.tool === "preview_order" && e.code === "OK") {
        const id = e.data?.confirmation_id;
        latestPreviewId = typeof id === "string" ? id : null;
        previewTurn = i;
        previewNeedsReconfirm = e.data?.requires_reconfirmation === true;
      }
      if (e.tool === "place_order" && e.code === "OK") latestPreviewId = null;
    }
  });
  const last = previous.at(-1);
  const apiAsked = Boolean(
    last?.events.some(
      (e) => e.tool === "place_order" && (RECONFIRM_CODES as readonly string[]).includes(e.code),
    ),
  );
  // Preview in turn N (needs re-confirmation) → yes in turn N+1, Genie asks again → yes again now.
  const genieAsked =
    latestPreviewId !== null &&
    previewNeedsReconfirm &&
    previewTurn === previous.length - 2 &&
    isExplicitYes(last?.userText ?? "");
  return {
    latestPreviewId,
    reconfirmAskedLastTurn: apiAsked || genieAsked,
    userSaidYes: isExplicitYes(current.userText),
    clarifiedLastTurn: Boolean(
      last?.events.some((e) => e.tool === "clarify"),
    ),
  };
}

/**
 * May this place_order call run? `thisTurn` holds the calls already made in the current turn.
 * Rules: a preview in an EARLIER turn; the id of the LATEST preview; an explicit yes from the user; no preview in
 * this same turn; user_reconfirmed only right after a re-confirmation question and a second yes.
 */
export function decidePlaceOrder(
  state: GateState,
  thisTurn: readonly ToolEvent[],
  input: Record<string, unknown>,
): GateDecision {
  if (thisTurn.some((e) => e.tool === "preview_order"))
    return {
      allow: false,
      reason:
        "You previewed the order in this turn. Show the summary and ask the user 'Shall I place it?' first.",
    };
  if (!state.latestPreviewId)
    return {
      allow: false,
      reason:
        "There is no order preview yet. Call preview_order, show the summary and ask the user to confirm first.",
    };
  if (input.confirmation_id !== state.latestPreviewId)
    return {
      allow: false,
      reason:
        "This confirmation id is not the one from the latest preview. Use the latest preview, or preview again and ask the user to confirm first.",
    };
  if (!state.userSaidYes)
    return {
      allow: false,
      reason:
        "The user's latest message is not an explicit yes. Ask the user to confirm first.",
    };
  const reconfirmed =
    input.user_reconfirmed === true || input.user_reconfirmed === "true";
  if (reconfirmed && !state.reconfirmAskedLastTurn)
    return {
      allow: false,
      reason:
        "user_reconfirmed=true is only allowed after place_order asked for re-confirmation and the user said yes again. Call place_order without it, or ask the user to confirm first.",
    };
  return { allow: true };
}

// ---------- reading turns out of AI SDK model messages ----------

type Part = { type?: string; [k: string]: unknown };

function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return (content as Part[])
    .filter((p) => p.type === "text" && typeof p.text === "string")
    .map((p) => p.text as string)
    .join(" ");
}

/**
 * Our server writes every result as "summary\n{json}". An error's JSON is exactly {code, message};
 * a success's JSON is the structuredContent (it never has both a string code and a string message).
 */
function readTextResult(parts: unknown): {
  code: string;
  data?: Record<string, unknown>;
} {
  const text = Array.isArray(parts)
    ? (parts as Part[]).find((p) => p.type === "text")?.text
    : undefined;
  if (typeof text !== "string") return { code: "OK" };
  try {
    const json = JSON.parse(text.split("\n").at(-1) ?? "") as Record<
      string,
      unknown
    >;
    if (typeof json.code === "string" && typeof json.message === "string")
      return { code: json.code };
    return { code: "OK", data: json };
  } catch {
    return { code: "OK" };
  }
}

/** The code and data of an MCP tool result (CallToolResult), as stored in a tool-result part's output. */
export function readToolOutput(output: unknown): {
  code: string;
  data?: Record<string, unknown>;
} {
  let value = output as Record<string, unknown> | undefined;
  // AI SDK wraps tool outputs: {type: "json", value} or {type: "error-text", value}.
  if (value && typeof value.type === "string" && "value" in value) {
    if (value.type === "error-text" || value.type === "error-json")
      return { code: "TOOL_ERROR" };
    // MCP results in model messages: {type: "content", value: [{type: "text", text: "summary\n{json}"}]}.
    if (value.type === "content") return readTextResult(value.value);
    // Genie's own tools send the model only the result text: {type: "text", value: "summary\n{json}"}.
    if (value.type === "text" && typeof value.value === "string")
      return readTextResult([{ type: "text", text: value.value }]);
    value = value.value as Record<string, unknown>;
  }
  if (!value || typeof value !== "object") return { code: "OK" };
  if (value.isError) {
    const text = (value.content as Part[] | undefined)?.find(
      (p) => p.type === "text",
    )?.text;
    const json = typeof text === "string" ? text.split("\n").at(-1) : undefined;
    try {
      const parsed = JSON.parse(json ?? "") as { code?: unknown };
      if (typeof parsed.code === "string") return { code: parsed.code };
    } catch {
      /* not JSON */
    }
    return { code: "TOOL_ERROR" };
  }
  const data = (value.structuredContent ?? value) as Record<string, unknown>;
  return { code: "OK", data };
}

/** Splits a conversation into turns: each user message plus the assistant's tool calls after it. */
export function turnsOf(messages: readonly ModelMessage[]): Turn[] {
  const turns: Turn[] = [];
  const pending = new Map<string, ToolEvent>();
  for (const m of messages) {
    if (m.role === "user") {
      turns.push({ userText: textOf(m.content), events: [] });
      continue;
    }
    const turn = turns.at(-1);
    if (!turn || !Array.isArray(m.content)) continue;
    for (const part of m.content as Part[]) {
      if (part.type === "tool-call") {
        const event: ToolEvent = {
          tool: String(part.toolName),
          input: (part.input ?? {}) as Record<string, unknown>,
          code: "PENDING",
        };
        pending.set(String(part.toolCallId), event);
        turn.events.push(event);
      } else if (part.type === "tool-result") {
        const event = pending.get(String(part.toolCallId));
        if (event) Object.assign(event, readToolOutput(part.output));
      }
    }
  }
  return turns;
}
