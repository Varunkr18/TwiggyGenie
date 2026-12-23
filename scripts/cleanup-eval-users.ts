/**
 * Deletes old eval users (POST /api/eval/token makes one per call). Their profile, cart, confirmations, orders and
 * tool_calls go with them (ON DELETE CASCADE). Prints counts only, never connection strings.
 *
 *   pnpm exec tsx scripts/cleanup-eval-users.ts --test [--older-than=24] [--dry-run]
 *   pnpm exec tsx scripts/cleanup-eval-users.ts --confirm-prod [--older-than=24] [--dry-run]
 *
 * --test           the TEST database (TEST_DATABASE_URL, after the usual safety checks).
 * (no --test)      the main/production database (DATABASE_URL_UNPOOLED). Refused unless --confirm-prod is given.
 * --older-than=H   only users created more than H hours ago (default 24; whole or decimal hours, > 0).
 * --dry-run        count what would be deleted, delete nothing.
 */
import { and, count, eq, lt } from "drizzle-orm";
import { safeErrorMessage } from "../apps/api/src/db/connection.ts";
import { createDb } from "../apps/api/src/db/index.ts";
import { users } from "../apps/api/src/db/schema.ts";
import { adminUrl } from "../apps/api/src/db/targets.ts";

const KNOWN = /^--(test|dry-run|confirm-prod|older-than=.+)$/;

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
  };
}

async function main(): Promise<void> {
  const opts = parseArgs(process.argv.slice(2));
  if (!opts.test && !opts.confirmProd)
    throw new Error(
      "Refusing to touch the main (production) database without --confirm-prod. Use --test for the test database.",
    );
  const target = opts.test ? "test" : "main";
  const cutoff = new Date(Date.now() - opts.hours * 3_600_000);
  const where = and(eq(users.isEvalUser, true), lt(users.createdAt, cutoff));
  const handle = createDb(adminUrl(target), { max: 1 });
  try {
    const [row] = await handle.db.select({ n: count() }).from(users).where(where);
    const n = row?.n ?? 0;
    console.log(
      `${target} database: ${n} eval user(s) created more than ${opts.hours} h ago (before ${cutoff.toISOString()}).`,
    );
    if (opts.dryRun) {
      console.log("dry run: nothing deleted.");
      return;
    }
    const deleted = await handle.db.delete(users).where(where).returning({ id: users.id });
    console.log(`deleted ${deleted.length} eval user(s) and their carts, confirmations, orders and tool_calls.`);
  } finally {
    await handle.close();
  }
}

main().catch((err: unknown) => {
  console.error(`cleanup-eval-users: ${safeErrorMessage(err)}`);
  process.exit(1);
});
