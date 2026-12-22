// Vitest global setup: runs once before the api tests.
import { createDb } from "../db/index.js";
import { runMigrations } from "../db/migrate.js";
import { seedDatabase } from "../db/seed.js";
import { adminUrl } from "../db/targets.js";

export default async function setup(): Promise<void> {
  // Throws (and so stops every test) if TEST_DATABASE_URL is missing or is a main database.
  const url = adminUrl("test");
  const handle = createDb(url, { max: 1 });
  try {
    await runMigrations(handle.db);
    await seedDatabase(handle.db);
  } finally {
    await handle.close();
  }
}
