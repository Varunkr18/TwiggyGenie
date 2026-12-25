// POST /api/chat: one Genie turn, streamed to useChat as a UI message stream.
// 1. The session cookie gives the user's API token (the browser never sees it).
// 2. The API reserves the turn under the chat limits (20 per 10 min per user, GENIE_DAILY_TURN_CAP per day), in
//    parallel with Genie's setup; the model is called only once the turn is reserved. Both turn calls carry
//    INTERNAL_API_KEY: the API refuses turn calls without it.
// 3. Genie runs the turn against our /mcp as this user; text, tool calls and tool results stream as they happen.
// 4. After the response, the turn's tokens, cost and timing are recorded on the API (for M11).
import {
  friendlyError,
  GENIE_ERROR_MESSAGE,
  GENIE_RESTING_MESSAGE,
  type ToolCallRecord,
  type TurnSummary,
} from "@twiggy/agent";
import {
  convertToModelMessages,
  createUIMessageStream,
  createUIMessageStreamResponse,
  safeValidateUIMessages,
  toUIMessageStream,
  type UIMessageStreamWriter,
} from "ai";
import { after, NextResponse } from "next/server";
import type { ChatNotice, GenieUIMessage } from "@/lib/chat-types";
import { callApi } from "@/lib/server/api";
import { genieFor } from "@/lib/server/genie";
import { jsonBody } from "@/lib/server/respond";
import { sessionToken } from "@/lib/server/session";

export const maxDuration = 60;

/** The conversation the browser may send: enough for the gate (it reads every turn), small enough to bound cost. */
const MAX_MESSAGES = 80;
const MAX_BODY_BYTES = 400_000;

const error = (status: number, code: string, message: string) =>
  NextResponse.json({ code, message }, { status });

/** A reply that is only a notice (a limit, the daily cap, Genie resting): no model call happened. */
function noticeResponse(notice: ChatNotice): Response {
  const stream = createUIMessageStream<GenieUIMessage>({
    execute: ({ writer }) => {
      writer.write({ type: "start" });
      writer.write({ type: "data-notice", data: notice });
      writer.write({ type: "finish" });
    },
  });
  return createUIMessageStreamResponse({ stream });
}

function recordUsage(token: string, turnId: string, model: string, s: TurnSummary | null) {
  after(async () => {
    await callApi(`/api/genie/turns/${turnId}`, {
      method: "PATCH",
      token,
      isInternal: true,
      body: s
        ? {
            model,
            input_tokens: s.usage.inputTokens,
            cached_input_tokens: s.usage.cachedInputTokens,
            output_tokens: s.usage.outputTokens,
            cost_usd: s.usage.costUsd,
            tool_calls: s.toolCalls.length,
            latency_ms: s.latencyMs,
            ...(s.error ? { error_code: s.error } : {}),
          }
        : { model, error_code: "ERROR" },
    });
  });
}

export async function POST(req: Request) {
  const token = await sessionToken();
  if (!token) return error(401, "UNAUTHORIZED", "Your session ended. Log in again to chat with Genie.");
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY_BYTES)
    return error(413, "VALIDATION_ERROR", "This conversation is too long. Start a new chat.");

  const body = await jsonBody(req);
  const checked = await safeValidateUIMessages<GenieUIMessage>({ messages: body?.messages });
  if (!checked.success) return error(400, "VALIDATION_ERROR", "Send the chat messages as useChat does.");
  const messages = checked.data.slice(-MAX_MESSAGES);
  if (messages.at(-1)?.role !== "user") return error(400, "VALIDATION_ERROR", "The last message must be the user's.");

  // The model sees text, tool calls and tool results; notices and timing parts are UI-only.
  const modelMessages = await convertToModelMessages(
    messages.map((m) => ({ ...m, parts: m.parts.filter((p) => !p.type.startsWith("data-")) })),
  );

  // Tool-end events before the stream writer exists are queued, then flushed.
  let writer: UIMessageStreamWriter<GenieUIMessage> | undefined;
  const queued: ToolCallRecord[] = [];
  const writeToolEnd = (w: UIMessageStreamWriter<GenieUIMessage>, r: ToolCallRecord) =>
    w.write({
      type: "data-tool-end",
      id: r.id!,
      data: { name: r.name, code: r.code, ms: r.ms, blocked: r.blocked, summary: r.summary },
    });
  const onToolEnd = (r: ToolCallRecord) => {
    if (!r.id) return;
    if (writer) writeToolEnd(writer, r);
    else queued.push(r);
  };
  const { genie, model } = genieFor(token, onToolEnd);

  // The turn reservation (chat limits) and Genie's setup (cart pre-fetch, tool list) run in parallel; the model
  // is called only after the reservation succeeds, so a refused turn never reaches OpenAI.
  const reserveP = callApi<{ turn_id: string }>("/api/genie/turns", { method: "POST", token, isInternal: true });
  const ready = reserveP.then((r) => {
    if (!r.ok) throw new Error("TURN_NOT_RESERVED");
  });
  const turnP = genie.streamTurn(modelMessages, { ready });
  turnP.catch(() => {}); // handled below, or the turn was refused

  const reserve = await reserveP;
  // A 401 about the internal key is a server setup problem (INTERNAL_API_KEY missing or different), not the session.
  if (reserve.status === 401 && /X-Twiggy-Internal-Key/.test(String((reserve.body as { message?: unknown }).message)))
    return noticeResponse({ kind: "error", text: "Genie can't reach Twiggy right now. Please try again in a moment." });
  if (reserve.status === 401) return error(401, "UNAUTHORIZED", "Your session ended. Log in again to chat with Genie.");
  if (!reserve.ok) {
    const message = (reserve.body as unknown as { message?: string }).message ?? "";
    if (reserve.status === 429)
      return noticeResponse(
        /resting for today/i.test(message)
          ? { kind: "daily_cap", text: "Genie is resting for today: the daily chat limit is used up. Please come back tomorrow." }
          : { kind: "rate_limit", text: `${message || "You're sending messages quickly."} Your cart is safe meanwhile.` },
      );
    return noticeResponse({ kind: "error", text: "Genie can't reach Twiggy right now. Please try again in a moment." });
  }
  const turnId = reserve.body.turn_id;

  const stream = createUIMessageStream<GenieUIMessage>({
    execute: async ({ writer: w }) => {
      writer = w;
      for (const r of queued.splice(0)) writeToolEnd(w, r);
      let turn;
      try {
        turn = await turnP;
      } catch (err) {
        const f = friendlyError(err);
        w.write({ type: "start" });
        w.write({ type: "data-notice", data: { kind: f.error === "QUOTA" ? "resting" : "error", text: f.reply } });
        w.write({ type: "finish" });
        recordUsage(token, turnId, model, null);
        return;
      }
      // Chunk by chunk, in order, so the turn info and "finish" always come after the reply.
      const ui = toUIMessageStream({
        stream: turn.stream.stream,
        sendReasoning: false,
        sendFinish: false,
        onError: (err) => friendlyError(err).reply,
      });
      for await (const chunk of ui) w.write(chunk as Parameters<typeof w.write>[0]);
      const s = await turn.done;
      if (s.error)
        w.write({
          type: "data-notice",
          data: s.error === "QUOTA"
            ? { kind: "resting", text: GENIE_RESTING_MESSAGE }
            : { kind: "error", text: GENIE_ERROR_MESSAGE },
        });
      w.write({
        type: "data-turn",
        data: {
          firstTextAtMs: s.timings.firstTextAtMs,
          firstEventAtMs: s.timings.firstEventAtMs,
          totalMs: s.timings.totalMs,
          modelCalls: s.timings.modelCalls,
        },
      });
      w.write({ type: "finish" });
      recordUsage(token, turnId, model, s);
    },
  });
  return createUIMessageStreamResponse({ stream });
}
