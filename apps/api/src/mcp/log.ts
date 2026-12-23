// tool_calls audit log (docs/PLAN.md section 6). Args are the parsed tool inputs: tokens never reach tools.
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

export async function logToolCall(
  db: Db,
  entry: {
    userId: string;
    tool: string;
    args: unknown;
    resultCode: string;
    durationMs: number;
  },
): Promise<void> {
  try {
    await db.insert(toolCalls).values({
      userId: entry.userId,
      tool: entry.tool,
      args: sanitizeArgs(entry.args ?? {}) as object,
      resultCode: entry.resultCode,
      durationMs: Math.max(0, Math.round(entry.durationMs)),
    });
  } catch (err) {
    // Logging must never break a tool call. Log only the error class.
    console.error(
      `[mcp] tool_calls insert failed: ${err instanceof Error ? err.name : typeof err}`,
    );
  }
}
