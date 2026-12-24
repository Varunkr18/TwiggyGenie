/**
 * Deletes ONE test account, with its profile, carts, confirmations, orders, tool_calls and genie_turns (all ON DELETE
 * CASCADE). Scoped on purpose, two ways to name it:
 *   --email=livecheck-…@example.com   a live-check signup (only that email pattern is accepted)
 *   --order-id=<uuid>                 the owner of that order, only if it is a demo/eval guest (is_eval_user, no email)
 * Exactly one user must match, and nothing is deleted without --yes. Prints counts only, never connection strings.
 * Eval cost rule: an EVAL guest (guest_kind eval) with genie_turns is refused unless --force: those rows are the
 * only record of an eval run's cost. Write evals/results-vN.json first (docs/PLAN.md section 13).
 *
 *   pnpm exec tsx scripts/delete-test-account.ts --email=livecheck-m10c-1@example.com --test          (dry run)
 *   pnpm exec tsx scripts/delete-test-account.ts --email=<…> --confirm-prod                            (dry run)
 *   pnpm exec tsx scripts/delete-test-account.ts --email=<…> --confirm-prod --yes                      (deletes)
 *   pnpm exec tsx scripts/delete-test-account.ts --order-id=<uuid> --confirm-prod [--yes] [--force]
 */
import { and, count, eq, isNull } from "drizzle-orm";
import { safeErrorMessage } from "../apps/api/src/db/connection.ts";
import { evalTurnsRefusal } from "../apps/api/src/db/eval-cleanup.ts";
import { createDb } from "../apps/api/src/db/index.ts";
import { genieTurns, orders, users } from "../apps/api/src/db/schema.ts";
import { adminUrl } from "../apps/api/src/db/targets.ts";

/** Only throwaway live-check accounts can be deleted with this script. */
const TEST_EMAIL = /^livecheck-[a-z0-9-]+@example\.com$/;
const KNOWN = /^--(test|confirm-prod|yes|force|email=.+|order-id=.+)$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

async function main(): Promise<void> {
  const args = process.argv.slice(2).filter((a) => a !== "--");
  const unknown = args.filter((a) => !KNOWN.test(a));
  if (unknown.length > 0) throw new Error(`unknown option(s): ${unknown.join(" ")}`);
  const email = args.find((a) => a.startsWith("--email="))?.slice("--email=".length).trim().toLowerCase() ?? "";
  const orderId = args.find((a) => a.startsWith("--order-id="))?.slice("--order-id=".length).trim().toLowerCase() ?? "";
  if (Boolean(email) === Boolean(orderId)) throw new Error("Give exactly one of --email or --order-id.");
  if (email && !TEST_EMAIL.test(email)) throw new Error("--email must be a livecheck-…@example.com test account.");
  if (orderId && !UUID.test(orderId)) throw new Error("--order-id must be a full order uuid.");
  const label = email || `the demo/eval guest who placed order ${orderId}`;
  const test = args.includes("--test");
  if (!test && !args.includes("--confirm-prod"))
    throw new Error("Refusing to touch the main (production) database without --confirm-prod. Use --test for the test database.");
  const target = test ? "test" : "main";

  const handle = createDb(adminUrl(target), { max: 1 });
  try {
    await handle.db.transaction(async (tx) => {
      const found = email
        ? await tx.select({ id: users.id, guestKind: users.guestKind }).from(users).where(eq(users.email, email))
        : await tx
            .select({ id: users.id, guestKind: users.guestKind })
            .from(orders)
            .innerJoin(users, eq(users.id, orders.userId))
            .where(and(eq(orders.id, orderId), eq(users.isEvalUser, true), isNull(users.email)));
      if (found.length !== 1) {
        console.log(`${target} database: ${found.length} matching user(s) for ${label}. Nothing to delete.`);
        return;
      }
      const user = found[0]!;
      const [o] = await tx.select({ n: count() }).from(orders).where(eq(orders.userId, user.id));
      const [turns] = await tx.select({ n: count() }).from(genieTurns).where(eq(genieTurns.userId, user.id));
      console.log(`${target} database: 1 user (${label}), ${o?.n ?? 0} order(s), ${turns?.n ?? 0} genie turn(s).`);
      const refusal = evalTurnsRefusal(user.guestKind, turns?.n ?? 0, args.includes("--force"));
      if (refusal) {
        console.log(refusal);
        process.exitCode = 1;
        return;
      }
      if (!args.includes("--yes")) {
        console.log("dry run: nothing deleted. Add --yes to delete.");
        return;
      }
      const deleted = await tx.delete(users).where(eq(users.id, user.id)).returning({ id: users.id });
      if (deleted.length !== 1) throw new Error(`expected to delete 1 user, deleted ${deleted.length}; rolled back.`);
      const [left] = await tx.select({ n: count() }).from(orders).where(eq(orders.userId, user.id));
      if ((left?.n ?? 0) !== 0) throw new Error("orders left after the delete; rolled back.");
      console.log("deleted the user and its profile, carts, confirmations, orders, tool_calls and genie_turns.");
    });
  } finally {
    await handle.close();
  }
}

main().catch((err: unknown) => {
  console.error(`delete-test-account: ${safeErrorMessage(err)}`);
  process.exit(1);
});
