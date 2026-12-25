import { attachDatabasePool } from "@vercel/functions";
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
  // pg-pool drops its own listener while a client is checked out (a transaction holds one between statements).
  // A dropped connection then emits 'error' on the client with no listener, which throws and kills the process.
  // This one stays for the client's life: the running query still rejects, and pool.release discards the client.
  pool.on("connect", (client) => {
    client.on("error", (err) => {
      console.error(
        `[db] client error, client discarded: ${safeErrorMessage(err)}`,
      );
    });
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

/** Pool options for the app's database. On Vercel idle clients close after 5 s (attachDatabasePool keeps the
 * instance alive until they have), locally they stay a minute. */
export function appPoolOptions(env: Record<string, string | undefined>): pg.PoolConfig {
  return env.VERCEL ? { max: 5, idleTimeoutMillis: 5_000 } : {};
}

/**
 * The app's database (DATABASE_URL, the Neon pooled string). Created once per instance on first use.
 * attachDatabasePool (Vercel Fluid compute) closes idle connections before the instance is suspended;
 * outside Vercel it does nothing.
 */
export function getDb(): Db {
  if (!appDb) {
    appDb = createDb(requireEnv("DATABASE_URL"), appPoolOptions(process.env));
    attachDatabasePool(appDb.pool);
  }
  return appDb.db;
}

/** Closes the app's pool. Call on shutdown (after the HTTP server stops). */
export async function closeDb(): Promise<void> {
  const handle = appDb;
  appDb = undefined;
  await handle?.close();
}
