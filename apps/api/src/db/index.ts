import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";
import { requireEnv } from "../env.js";
import { poolConfigFor, safeErrorMessage } from "./connection.js";
import { instrumentPool } from "./query-stats.js";
import * as schema from "./schema.js";

export { schema };
export type Db = NodePgDatabase<typeof schema>;

export interface DbHandle {
  pool: pg.Pool;
  db: Db;
  /** Ends the pool once; later calls do nothing. */
  close(): Promise<void>;
}

/** One pg Pool + one drizzle instance for a database URL. */
export function createDb(
  url: string,
  poolOptions: pg.PoolConfig = {},
): DbHandle {
  const pool = new pg.Pool(
    // Keep idle connections for a minute: a new Neon connection costs several round trips (TLS + SCRAM).
    poolConfigFor(url, { max: 5, idleTimeoutMillis: 60_000, ...poolOptions }),
  );
  instrumentPool(pool);
  // Neon closes idle connections (scale to zero, pooler restarts). Without a listener that crashes the process.
  pool.on("error", (err) => {
    console.error(
      `[db] idle client error, client discarded: ${safeErrorMessage(err)}`,
    );
  });
  const db = drizzle({ client: pool, schema });
  let closing: Promise<void> | undefined;
  return {
    pool,
    db,
    close: () => (closing ??= pool.end()),
  };
}

let appDb: DbHandle | undefined;

/** The app's database (DATABASE_URL, the Neon pooled string). Created on first use. */
export function getDb(): Db {
  appDb ??= createDb(requireEnv("DATABASE_URL"));
  return appDb.db;
}

/** Closes the app's pool. Call on shutdown (after the HTTP server stops). */
export async function closeDb(): Promise<void> {
  const handle = appDb;
  appDb = undefined;
  await handle?.close();
}
