// /api/genie: bookkeeping for Genie chat turns (the agent itself runs in apps/web).
// POST /turns reserves a turn under two limits, stored in the database so they hold across serverless instances:
//   - per user: at most `userLimit` turns in `userWindowMs` (default 20 per 10 minutes);
//   - per day, all users together: at most `dailyTurnCap` turns (GENIE_DAILY_TURN_CAP, default 60), the day
//     starting at midnight India time. This protects the OpenAI credit.
// PATCH /turns/:id records the turn's usage (tokens, estimated cost) for the logged-in user's own turn only.
import { and, eq, sql } from "drizzle-orm";
import { Router } from "express";
import { z } from "zod";
import { type AuthDeps, currentUser, requireUser } from "../auth/require-user.js";
import { genieTurns } from "../db/schema.js";
import { ApiError, validationError } from "../http/errors.js";

export interface GenieLimits {
  userLimit: number;
  userWindowMs: number;
  dailyTurnCap: number;
}

export const DEFAULT_GENIE_LIMITS: GenieLimits = {
  userLimit: 20,
  userWindowMs: 10 * 60_000,
  dailyTurnCap: 60,
};

const IST_OFFSET_MS = 5.5 * 60 * 60_000;
const DAY_MS = 24 * 60 * 60_000;

/** Midnight India time at or before `now`. */
export function istDayStart(now: Date): Date {
  const local = now.getTime() + IST_OFFSET_MS;
  return new Date(Math.floor(local / DAY_MS) * DAY_MS - IST_OFFSET_MS);
}

const usageSchema = z
  .object({
    model: z.string().max(100).optional(),
    input_tokens: z.number().int().min(0).optional(),
    cached_input_tokens: z.number().int().min(0).optional(),
    output_tokens: z.number().int().min(0).optional(),
    cost_usd: z.number().min(0).optional(),
    tool_calls: z.number().int().min(0).optional(),
    latency_ms: z.number().int().min(0).optional(),
    error_code: z.string().max(40).optional(),
  })
  .strict();

const uuidSchema = z.string().uuid();

export function genieRouter(
  deps: AuthDeps,
  limits: GenieLimits & { now: () => Date },
): Router {
  const router = Router();
  router.use(requireUser(deps));

  router.post("/turns", async (_req, res) => {
    const user = currentUser(res);
    const now = limits.now();
    const since = new Date(now.getTime() - limits.userWindowMs);
    const dayStart = istDayStart(now);

    const outcome = await deps.getDb().transaction(async (tx) => {
      // One reservation at a time across all instances, so two parallel turns can't both take the last slot.
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('genie_turns'))`);
      // Counts and the conditional insert in ONE statement (fewer round trips on the chat's critical path).
      // It runs after the lock, so under READ COMMITTED its snapshot sees every turn reserved before it.
      const result = await tx.execute<{ mine: number; all_n: number; id: string | null }>(sql`
        WITH mine AS (
          SELECT count(*)::int AS n FROM ${genieTurns}
          WHERE ${genieTurns.userId} = ${user.id} AND ${genieTurns.createdAt} >= ${since.toISOString()}
        ), all_turns AS (
          SELECT count(*)::int AS n FROM ${genieTurns} WHERE ${genieTurns.createdAt} >= ${dayStart.toISOString()}
        ), ins AS (
          INSERT INTO ${genieTurns} (user_id, created_at)
          SELECT ${user.id}, ${now.toISOString()}
          WHERE (SELECT n FROM all_turns) < ${limits.dailyTurnCap} AND (SELECT n FROM mine) < ${limits.userLimit}
          RETURNING id
        )
        SELECT (SELECT n FROM mine) AS mine, (SELECT n FROM all_turns) AS all_n, (SELECT id FROM ins) AS id`);
      const row = result.rows[0]!;
      if (row.id) return { id: row.id, used: row.mine + 1 };
      return row.all_n >= limits.dailyTurnCap ? ("DAILY" as const) : ("USER" as const);
    });

    if (outcome === "DAILY")
      throw ApiError.of(
        "RATE_LIMITED",
        "Genie is resting for today: the daily chat limit is used up. Please try again tomorrow.",
      );
    if (outcome === "USER")
      throw ApiError.of(
        "RATE_LIMITED",
        `You have sent ${limits.userLimit} messages in ${Math.round(limits.userWindowMs / 60_000)} minutes. Take a short break, then try again.`,
      );
    res.status(201).json({
      turn_id: outcome.id,
      remaining_in_window: Math.max(0, limits.userLimit - outcome.used),
    });
  });

  router.patch("/turns/:id", async (req, res) => {
    const id = uuidSchema.safeParse(req.params.id);
    if (!id.success) throw validationError("The turn id must be a UUID from POST /api/genie/turns.");
    const body = usageSchema.safeParse(req.body ?? {});
    if (!body.success)
      throw validationError("Send only model, token counts, cost_usd, tool_calls, latency_ms and error_code.");
    const u = body.data;
    const updated = await deps
      .getDb()
      .update(genieTurns)
      .set({
        model: u.model,
        inputTokens: u.input_tokens,
        cachedInputTokens: u.cached_input_tokens,
        outputTokens: u.output_tokens,
        costUsd: u.cost_usd,
        toolCalls: u.tool_calls,
        latencyMs: u.latency_ms,
        errorCode: u.error_code,
      })
      .where(and(eq(genieTurns.id, id.data), eq(genieTurns.userId, currentUser(res).id)))
      .returning({ id: genieTurns.id });
    if (updated.length === 0)
      throw ApiError.of("NOT_FOUND", "No such turn for this user. Use the turn_id from POST /api/genie/turns.");
    res.json({ turn_id: id.data });
  });

  return router;
}
