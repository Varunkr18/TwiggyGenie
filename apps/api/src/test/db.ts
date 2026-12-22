import { createDb, type DbHandle } from "../db/index.js";
import { safeTestDatabaseUrl } from "../db/targets.js";

/** A connection to the test database (never DATABASE_URL). Close it in afterAll. */
export function connectTestDb(): DbHandle {
  return createDb(safeTestDatabaseUrl(), { max: 2 });
}
