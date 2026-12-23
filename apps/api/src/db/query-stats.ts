// Dev-only per-request database stats: how many queries a request ran and how long they took.
// Counts and milliseconds only: never SQL text, parameters or tokens.
import { AsyncLocalStorage } from "node:async_hooks";
import type { RequestHandler } from "express";
import type pg from "pg";

export interface QueryStats {
  queries: number;
  dbMs: number;
}

const als = new AsyncLocalStorage<QueryStats>();

/** On in development only (not in production, not in tests). */
export const requestLogEnabled = () =>
  process.env.NODE_ENV !== "production" && !process.env.VITEST;

type AnyFn = (...args: unknown[]) => unknown;

/** Calls `invoke` and adds one query and its time to `stats` (callback or promise form). */
function track(stats: QueryStats, args: unknown[], invoke: (a: unknown[]) => unknown) {
  const start = performance.now();
  const done = () => {
    stats.queries += 1;
    stats.dbMs += performance.now() - start;
  };
  const last = args.at(-1);
  if (typeof last === "function") {
    const cb = last as AnyFn;
    return invoke([...args.slice(0, -1), (...r: unknown[]) => (done(), cb(...r))]);
  }
  const out = invoke(args);
  if (out && typeof (out as Promise<unknown>).then === "function")
    (out as Promise<unknown>).then(done, done);
  return out;
}

/**
 * Counts every query the pool runs inside a request scope. pool.query (no transaction) is counted once, at the
 * pool; clients checked out for a transaction are counted per query, so BEGIN and COMMIT count too.
 */
export function instrumentPool(pool: pg.Pool): void {
  const poolQuery = pool.query.bind(pool) as AnyFn;
  (pool as unknown as { query: AnyFn }).query = (...args: unknown[]) => {
    const stats = als.getStore();
    if (!stats) return poolQuery(...args);
    // The inner client.query must not count the same query again.
    return track(stats, args, (a) => als.exit(() => poolQuery(...a)));
  };
  pool.on("connect", (client) => {
    const clientQuery = client.query.bind(client) as AnyFn;
    (client as unknown as { query: AnyFn }).query = (...args: unknown[]) => {
      const stats = als.getStore();
      return stats ? track(stats, args, (a) => clientQuery(...a)) : clientQuery(...args);
    };
  });
}

/** Starts a stats scope for the request and prints one line when the response is sent. */
export function requestLog(describe: (req: Parameters<RequestHandler>[0]) => string): RequestHandler {
  return (req, res, next) => {
    const stats: QueryStats = { queries: 0, dbMs: 0 };
    const started = performance.now();
    res.locals.queryStats = stats;
    res.on("finish", () => {
      console.log(
        `[req] ${req.method} ${req.baseUrl}${req.path} ${describe(req)}${res.statusCode} ` +
          `${Math.round(performance.now() - started)}ms queries=${stats.queries} db=${Math.round(stats.dbMs)}ms`,
      );
    });
    als.run(stats, next);
  };
}

/**
 * Re-enters the request's stats scope. Body parsers resume from stream events, which lose the async context,
 * so this runs right after each express.json().
 */
export const queryStatsScope: RequestHandler = (_req, res, next) => {
  const stats = res.locals.queryStats as QueryStats | undefined;
  if (stats) als.run(stats, next);
  else next();
};
