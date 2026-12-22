// Database admin commands. Usage (from the repo root):
//   pnpm --filter @twiggy/api db:migrate [-- --test]
//   pnpm --filter @twiggy/api db:seed    [-- --test]
//   pnpm --filter @twiggy/api db:reset          (test database only)
// main = DATABASE_URL_UNPOOLED (Neon direct). --test = TEST_DATABASE_URL (direct host), after safety checks.
import { sql } from "drizzle-orm";
import { safeErrorMessage } from "./connection.js";
import { createDb, type Db } from "./index.js";
import { runMigrations } from "./migrate.js";
import { seedDatabase } from "./seed.js";
import { adminUrl, type Target } from "./targets.js";

async function seedAndReport(db: Db): Promise<void> {
  const counts = await seedDatabase(db);
  console.log(
    `seeded: restaurants=${counts.restaurants} dishes=${counts.dishes} closed=${counts.closed} cities=${counts.cities}`,
  );
}

/** Drops everything (tables, enums, migration journal) and rebuilds. Test database only. */
async function reset(db: Db): Promise<void> {
  await db.execute(sql`DROP SCHEMA IF EXISTS drizzle CASCADE`);
  await db.execute(sql`DROP SCHEMA IF EXISTS public CASCADE`);
  await db.execute(sql`CREATE SCHEMA public`);
  await runMigrations(db);
  console.log("reset: schema dropped and migrations applied");
  await seedAndReport(db);
}

async function main(): Promise<void> {
  const [command, ...flags] = process.argv.slice(2).filter((a) => a !== "--");
  const unknown = flags.filter((f) => f !== "--test");
  if (unknown.length > 0)
    throw new Error(`unknown option(s): ${unknown.join(" ")}`);
  const target: Target =
    command === "reset" || flags.includes("--test") ? "test" : "main";

  const handle = createDb(adminUrl(target), { max: 1 });
  try {
    console.log(`db ${command} → ${target} database`);
    switch (command) {
      case "migrate":
        await runMigrations(handle.db);
        console.log("migrations applied");
        break;
      case "seed":
        await seedAndReport(handle.db);
        break;
      case "reset":
        await reset(handle.db);
        break;
      default:
        throw new Error(
          `unknown command "${command ?? ""}" (expected migrate, seed or reset)`,
        );
    }
  } finally {
    await handle.close();
  }
}

main().catch((err: unknown) => {
  console.error(`db command failed: ${safeErrorMessage(err)}`);
  process.exitCode = 1;
});
