// tool_calls audit log (docs/PLAN.md section 6). Args are the parsed tool inputs: tokens never reach tools.
import { waitUntil } from "@vercel/functions";
import type { Db } from "../db/index.js";
import { toolCalls } from "../db/schema.js";

const MAX_STRING = 200;
const MAX_DEPTH = 4;

/** A JSON-safe copy with long strings cut and deep nesting dropped. */
export function sanitizeArgs(value: unknown, depth = 0): unknown {
  if (typeof value === "string")
    return value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}…` : value;
  if (typeof value === "number" || typeof value === "boolean" || value === null)
    return value;
  if (depth >= MAX_DEPTH) return "[truncated]";
  if (Array.isArray(value))
    return value.slice(0, 50).map((v) => sanitizeArgs(v, depth + 1));
  if (typeof value === "object" && value !== undefined) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value).slice(0, 50)) {
      if (v !== undefined) out[k] = sanitizeArgs(v, depth + 1);
    }
    return out;
  }
  return null;
}

/** One tool call, queued during the request. */
export interface PendingToolCall {
  userId: string;
  tool: string;
  args: unknown;
  resultCode: string;
}

/** Writes the request's tool calls in ONE insert. Never throws: logging must never break a tool call. */
export async function logToolCalls(
  db: Db,
  entries: PendingToolCall[],
  durationMs: number,
): Promise<void> {
  if (entries.length === 0) return;
  try {
    await db.insert(toolCalls).values(
      entries.map((e) => ({
        userId: e.userId,
        tool: e.tool,
        args: sanitizeArgs(e.args ?? {}) as object,
        resultCode: e.resultCode,
        durationMs: Math.max(0, Math.round(durationMs)),
      })),
    );
  } catch (err) {
    // Log only the error class.
    console.error(
      `[mcp] tool_calls insert failed: ${err instanceof Error ? err.name : typeof err}`,
    );
  }
}

const inFlight = new Set<Promise<void>>();

/** The parts of an Express response logAfterResponse needs. */
export interface FinishingResponse {
  once(event: "finish" | "close", listener: () => void): unknown;
}

/**
 * Writes the request's tool calls once the response has been sent, without delaying it. Call it while the
 * request is being handled: the promise is registered with `keepAlive` (waitUntil from @vercel/functions) so a
 * Vercel Function is not suspended before the insert finishes. Outside Vercel waitUntil does nothing.
 * `entries` and `started` are read when the response finishes, so tool calls made during the request count.
 */
export function logAfterResponse(
  res: FinishingResponse,
  getDb: () => Db,
  entries: PendingToolCall[],
  started: number,
  keepAlive: (p: Promise<unknown>) => void = waitUntil,
): void {
  const sent = new Promise<void>((resolve) => {
    res.once("finish", resolve);
    res.once("close", resolve);
  });
  const p: Promise<void> = sent
    .then(() => logToolCalls(getDb(), entries, performance.now() - started))
    .finally(() => inFlight.delete(p));
  inFlight.add(p);
  keepAlive(p);
}

/** Resolves when every queued tool_calls insert has finished (tests, shutdown). */
export async function settleToolLogs(): Promise<void> {
  while (inFlight.size > 0) await Promise.all([...inFlight]);
}
