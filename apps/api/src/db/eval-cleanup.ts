// Old guest cleanup (scripts/cleanup-eval-users.ts). Deleting a user deletes its genie_turns (ON DELETE CASCADE),
// and those rows are the only record of an eval run's tokens and cost. So an EVAL guest (guest_kind 'eval') that
// has genie_turns is kept until an eval report (evals/results-vN.json) that already holds the totals covers it.
// Demo guests and guests with no turns go after the cutoff as before.
import { and, eq, inArray, lt, max } from "drizzle-orm";
import type { Db } from "./index.js";
import { genieTurns, users } from "./schema.js";

/** The part of evals/results-vN.json cleanup relies on. */
export interface EvalReport {
  generatedAt: Date;
  userIds: Set<string>;
}

const REPORT_NAME = /^results-(v\d+|holdout|holdout-after-fix)(-partial|-old-api)?\.json$/;

/** Parses an eval report. Throws, with what to fix, unless it has generated_at, numeric totals and user_ids. */
export function parseEvalReport(fileName: string, text: string): EvalReport {
  if (!REPORT_NAME.test(fileName))
    throw new Error(`--report must name an evals/results-vN.json file, not ${fileName}.`);
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`${fileName} is not valid JSON. Write the eval report first, then run cleanup.`);
  }
  const r = (data ?? {}) as { generated_at?: unknown; totals?: Record<string, unknown>; user_ids?: unknown };
  const generatedAt = typeof r.generated_at === "string" ? new Date(r.generated_at) : null;
  if (!generatedAt || Number.isNaN(generatedAt.getTime()))
    throw new Error(`${fileName} has no valid generated_at (ISO time). Rewrite the eval report.`);
  const total = (k: string) => typeof r.totals?.[k] === "number" && Number.isFinite(r.totals[k]) && r.totals[k] >= 0;
  if (!total("turns") || !total("cost_usd"))
    throw new Error(`${fileName} has no totals.turns and totals.cost_usd. Keep the totals in the report before cleanup.`);
  if (!Array.isArray(r.user_ids) || !r.user_ids.every((id) => typeof id === "string"))
    throw new Error(`${fileName} has no user_ids list. The report must list the eval users it covers.`);
  return { generatedAt, userIds: new Set(r.user_ids as string[]) };
}

export interface CleanupResult {
  /** Guests deleted (or, in a dry run, that would be). */
  deleted: number;
  /** Eval guests kept: they have genie_turns that no report covers yet. */
  keptForReport: number;
}

/**
 * Deletes guests (is_eval_user) created before the cutoff, except eval guests whose genie_turns no report covers.
 * A report covers a user when it lists the id and was generated after that user's last turn.
 * One transaction; the candidate rows are locked so no new turn can land between the check and the delete.
 */
export async function cleanupGuests(
  db: Db,
  opts: { cutoff: Date; report: EvalReport | null; dryRun: boolean },
): Promise<CleanupResult> {
  return db.transaction(async (tx) => {
    const candidates = await tx
      .select({ id: users.id, guestKind: users.guestKind })
      .from(users)
      .where(and(eq(users.isEvalUser, true), lt(users.createdAt, opts.cutoff)))
      .for("update");
    if (candidates.length === 0) return { deleted: 0, keptForReport: 0 };

    const evalIds = candidates.filter((c) => c.guestKind === "eval").map((c) => c.id);
    const lastTurns = new Map<string, Date>();
    for (let i = 0; i < evalIds.length; i += 1000) {
      const rows = await tx
        .select({ userId: genieTurns.userId, last: max(genieTurns.createdAt) })
        .from(genieTurns)
        .where(inArray(genieTurns.userId, evalIds.slice(i, i + 1000)))
        .groupBy(genieTurns.userId);
      for (const row of rows) if (row.last) lastTurns.set(row.userId, row.last);
    }

    const covered = (id: string, last: Date) =>
      opts.report !== null && opts.report.userIds.has(id) && opts.report.generatedAt >= last;
    const keep = new Set([...lastTurns].filter(([id, last]) => !covered(id, last)).map(([id]) => id));
    const doomed = candidates.map((c) => c.id).filter((id) => !keep.has(id));

    if (!opts.dryRun)
      for (let i = 0; i < doomed.length; i += 1000)
        await tx.delete(users).where(inArray(users.id, doomed.slice(i, i + 1000)));
    return { deleted: doomed.length, keptForReport: keep.size };
  });
}

/** Why deleting one guest must wait (an eval guest with genie_turns, no --force), or null if it may go. */
export function evalTurnsRefusal(guestKind: string | null, turns: number, force: boolean): string | null {
  if (guestKind !== "eval" || turns === 0 || force) return null;
  return `refused: an eval guest with ${turns} genie turn(s), its cost records. Write evals/results-vN.json first, or add --force.`;
}
