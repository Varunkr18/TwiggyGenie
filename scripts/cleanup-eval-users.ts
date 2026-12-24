/**
 * Deletes old guests (is_eval_user: /api/eval/token and "Try the demo" make one per call). Their profile, cart,
 * confirmations, orders, tool_calls and genie_turns go with them (ON DELETE CASCADE). Prints counts only, never
 * connection strings.
 *
 * Eval cost rule: genie_turns hold the tokens and cost of a run. An EVAL guest (guest_kind 'eval') with genie_turns
 * is kept until --report names an evals/results-vN.json that already holds the totals and lists that user
 * (apps/api/src/db/eval-cleanup.ts). Demo guests and guests with no turns go after --older-than as before.
 *
 *   pnpm exec tsx scripts/cleanup-eval-users.ts --test [--older-than=24] [--dry-run] [--report=evals/results-v1.json]
 *   pnpm exec tsx scripts/cleanup-eval-users.ts --confirm-prod [--older-than=24] [--dry-run] [--report=…]
 *
 * --test           the TEST database (TEST_DATABASE_URL, after the usual safety checks).
 * (no --test)      the main/production database (DATABASE_URL_UNPOOLED). Refused unless --confirm-prod is given.
 * --older-than=H   only users created more than H hours ago (default 24; whole or decimal hours, > 0).
 * --dry-run        count what would be deleted, delete nothing.
 * --report=PATH    the eval report written for the run; its listed eval users may go with their turns.
 */
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { safeErrorMessage } from "../apps/api/src/db/connection.ts";
import { cleanupGuests, parseEvalReport } from "../apps/api/src/db/eval-cleanup.ts";
import { createDb } from "../apps/api/src/db/index.ts";
import { adminUrl } from "../apps/api/src/db/targets.ts";

const KNOWN = /^--(test|dry-run|confirm-prod|older-than=.+|report=.+)$/;

function parseArgs(argv: string[]) {
  const args = argv.filter((a) => a !== "--");
  const unknown = args.filter((a) => !KNOWN.test(a));
  if (unknown.length > 0) throw new Error(`unknown option(s): ${unknown.join(" ")}`);
  const older = args.find((a) => a.startsWith("--older-than="))?.slice("--older-than=".length) ?? "24";
  const hours = Number(older);
  if (!Number.isFinite(hours) || hours <= 0)
    throw new Error("--older-than must be a number of hours greater than 0");
  return {
    test: args.includes("--test"),
    dryRun: args.includes("--dry-run"),
    confirmProd: args.includes("--confirm-prod"),
    hours,
    report: args.find((a) => a.startsWith("--report="))?.slice("--report=".length) ?? null,
  };
}

async function main(): Promise<void> {
  const opts = parseArgs(process.argv.slice(2));
  if (!opts.test && !opts.confirmProd)
    throw new Error(
      "Refusing to touch the main (production) database without --confirm-prod. Use --test for the test database.",
    );
  // Read the report before connecting, so a bad one fails fast and deletes nothing.
  const report = opts.report ? parseEvalReport(basename(opts.report), readFileSync(opts.report, "utf8")) : null;
  const target = opts.test ? "test" : "main";
  const cutoff = new Date(Date.now() - opts.hours * 3_600_000);
  const handle = createDb(adminUrl(target), { max: 1 });
  try {
    const r = await cleanupGuests(handle.db, { cutoff, report, dryRun: opts.dryRun });
    const verb = opts.dryRun ? "would delete" : "deleted";
    console.log(
      `${target} database: ${verb} ${r.deleted} guest(s) created more than ${opts.hours} h ago (before ${cutoff.toISOString()}).`,
    );
    if (r.keptForReport > 0)
      console.log(
        `kept ${r.keptForReport} eval guest(s) with genie_turns not covered by ${opts.report ?? "an eval report"}: ` +
          "write evals/results-vN.json (totals + user_ids) first, then rerun with --report.",
      );
    if (opts.dryRun) console.log("dry run: nothing deleted.");
  } finally {
    await handle.close();
  }
}

main().catch((err: unknown) => {
  console.error(`cleanup-eval-users: ${safeErrorMessage(err)}`);
  process.exit(1);
});
