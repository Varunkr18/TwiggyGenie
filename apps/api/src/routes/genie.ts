// /api/genie: bookkeeping for Genie chat turns (the agent itself runs in apps/web, or in the eval runner).
// Only callers holding INTERNAL_API_KEY (X-Twiggy-Internal-Key, compared in constant time) may use it: the Genie web
// server and the eval runner. With the key unset every call is refused. A user token alone is not enough, so nobody
// can fill the shared daily cap or write made-up usage directly.
// POST /turns reserves a turn under limits stored in the database, so they hold across serverless instances:
//   - per user: at most `userLimit` turns in `userWindowMs` (default 20 per 10 minutes);
//   - per day (from midnight India time), two separate pools:
//       public (accounts and demo guests): `dailyTurnCap` (GENIE_DAILY_TURN_CAP, default 60), protects the OpenAI credit;
//       eval guests (guest_kind 'eval'):  `evalDailyTurnCap` (EVAL_DAILY_TURN_CAP, default 400), so an eval run never
//       uses up the public pool, and public chat never blocks an eval run.
// PATCH /turns/:id records the turn's usage (tokens, estimated cost) for the logged-in user's own turn only.
import { and, eq, sql } from "drizzle-orm";
import { Router } from "express";
import { z } from "zod";
import type { NextFunction, Request, Response } from "express";
import { type AuthDeps, currentUser, requireUser } from "../auth/require-user.js";
import { genieTurns, users } from "../db/schema.js";
import { INTERNAL_KEY_HEADER, safeEqual } from "../http/client-key.js";
import { ApiError, sendError, validationError } from "../http/errors.js";

export interface GenieLimits {
  userLimit: number;
  userWindowMs: number;
  dailyTurnCap: number;
  evalDailyTurnCap: number;
}

export const DEFAULT_GENIE_LIMITS: GenieLimits = {
  userLimit: 20,
  userWindowMs: 10 * 60_000,
  dailyTurnCap: 60,
  evalDailyTurnCap: 400,
};

export const INTERNAL_KEY_MESSAGE =
  "Genie turns can only be reserved or recorded by the Twiggy web app or the eval runner. Chat through the web " +
  "app; a server caller must send X-Twiggy-Internal-Key with the API's INTERNAL_API_KEY.";

/** Express middleware: 401 UNAUTHORIZED unless X-Twiggy-Internal-Key matches INTERNAL_API_KEY (unset = refuse all). */
export function requireInternalKey(internalApiKey: string | undefined) {
  return (req: Request, res: Response, next: NextFunction) => {
    const key = req.get(INTERNAL_KEY_HEADER);
    if (!internalApiKey || !key || !safeEqual(key, internalApiKey)) {
      sendError(res, 401, "UNAUTHORIZED", INTERNAL_KEY_MESSAGE);
      return;
    }
    next();
  };
}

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
  limits: GenieLimits & { now: () => Date; internalApiKey?: string },
): Router {
  const router = Router();
  router.use(requireInternalKey(limits.internalApiKey), requireUser(deps));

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
      // The day's count covers only the caller's pool: eval guests' turns, or everyone else's.
      const result = await tx.execute<{ mine: number; pool_n: number; is_eval: boolean; id: string | null }>(sql`
        WITH me AS (
          SELECT coalesce(${users.guestKind} = 'eval', false) AS is_eval FROM ${users} WHERE ${users.id} = ${user.id}
        ), mine AS (
          SELECT count(*)::int AS n FROM ${genieTurns}
          WHERE ${genieTurns.userId} = ${user.id} AND ${genieTurns.createdAt} >= ${since.toISOString()}
        ), pool AS (
          SELECT count(*)::int AS n FROM ${genieTurns} gt JOIN ${users} u ON u.id = gt.user_id
          WHERE gt.created_at >= ${dayStart.toISOString()}
            AND coalesce(u.guest_kind = 'eval', false) = (SELECT is_eval FROM me)
        ), ins AS (
          INSERT INTO ${genieTurns} (user_id, created_at)
          SELECT ${user.id}, ${now.toISOString()}
          WHERE (SELECT n FROM pool) < (CASE WHEN (SELECT is_eval FROM me) THEN ${limits.evalDailyTurnCap}::int ELSE ${limits.dailyTurnCap}::int END)
            AND (SELECT n FROM mine) < ${limits.userLimit}
          RETURNING id
        )
        SELECT (SELECT n FROM mine) AS mine, (SELECT n FROM pool) AS pool_n, (SELECT is_eval FROM me) AS is_eval,
          (SELECT id FROM ins) AS id`);
      const row = result.rows[0]!;
      if (row.id) return { id: row.id, used: row.mine + 1 };
      const cap = row.is_eval ? limits.evalDailyTurnCap : limits.dailyTurnCap;
      if (row.pool_n >= cap) return row.is_eval ? ({ evalDaily: row.pool_n } as const) : ("DAILY" as const);
      return "USER" as const;
    });

    if (typeof outcome === "object" && "evalDaily" in outcome) {
      const resetsAt = new Date(dayStart.getTime() + 24 * 3_600_000); // the next IST midnight (India has no DST)
      const minutes = Math.max(1, Math.ceil((resetsAt.getTime() - now.getTime()) / 60_000));
      const left = minutes >= 60 ? `${Math.floor(minutes / 60)} h ${minutes % 60} min` : `${minutes} min`;
      throw ApiError.of(
        "RATE_LIMITED",
        `The eval daily limit is used up: ${outcome.evalDaily} of ${limits.evalDailyTurnCap} turns used today. It resets at 00:00 India time (in ${left}). Stop the run and resume then, or raise EVAL_DAILY_TURN_CAP.`,
      );
    }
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
