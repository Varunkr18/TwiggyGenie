// A dropped database connection (Neon pooler restart, ECONNRESET) must not kill the process: the request that
// hit it gets a clean 503 "try again", and the next request reconnects.
import { sql } from "drizzle-orm";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { testApp } from "../test/app.js";
import { isConnectionError } from "./connection.js";

const t = testApp();
afterAll(() => t.close());

const connectionError = () =>
  Object.assign(new Error("read ECONNRESET"), { code: "ECONNRESET" });

/** Makes pool.query fail like a dropped connection for statements matching `match`. Returns the undo. */
function dropQueries(match: RegExp): () => void {
  const original = t.pool.query.bind(t.pool) as (...a: unknown[]) => unknown;
  (t.pool as unknown as { query: unknown }).query = (...args: unknown[]) => {
    const first = args[0] as string | { text?: string };
    const text = typeof first === "string" ? first : (first?.text ?? "");
    return match.test(text) ? Promise.reject(connectionError()) : original(...args);
  };
  return () => {
    (t.pool as unknown as { query: unknown }).query = original;
  };
}

async function evalToken(): Promise<string> {
  const res = await request(t.app)
    .post("/api/eval/token")
    .send({ diet: "veg", city: "Bengaluru", budget: 500 });
  expect(res.status).toBe(200);
  t.track(res.body.token);
  return res.body.token;
}

describe("isConnectionError", () => {
  it("recognises dropped connections, also inside a drizzle wrapper", () => {
    expect(isConnectionError(connectionError())).toBe(true);
    expect(isConnectionError(new Error("Connection terminated unexpectedly"))).toBe(true);
    expect(isConnectionError(Object.assign(new Error("x"), { code: "57P01" }))).toBe(true);
    expect(isConnectionError(Object.assign(new Error("x"), { code: "08006" }))).toBe(true);
    const wrapped = Object.assign(new Error("Failed query: select 1"), {
      name: "DrizzleQueryError",
      cause: connectionError(),
    });
    expect(isConnectionError(wrapped)).toBe(true);
  });

  it("does not match ordinary errors, or user text inside a drizzle message", () => {
    expect(isConnectionError(new Error("boom"))).toBe(false);
    expect(isConnectionError(Object.assign(new Error("duplicate key"), { code: "23505" }))).toBe(false);
    expect(isConnectionError("ECONNRESET")).toBe(false);
    const sneaky = Object.assign(new Error("Failed query: ... params: connection error"), {
      name: "DrizzleQueryError",
      cause: Object.assign(new Error("syntax error"), { code: "42601" }),
    });
    expect(isConnectionError(sneaky)).toBe(false);
  });
});

describe("a connection killed while a client is checked out", () => {
  it("does not crash the process, fails that work, and the pool reconnects", async () => {
    // A transaction holds one client between statements. pg-pool has no error listener on it then, so an
    // unlistened 'error' event here is an uncaught exception (vitest would fail the run).
    const failure = await t.db
      .transaction(async (tx) => {
        await tx.execute(sql`select 1`);
        const pid = (await tx.execute(sql`select pg_backend_pid() as pid`)).rows[0]!.pid;
        const killer = await t.pool.connect();
        try {
          await killer.query("select pg_terminate_backend($1)", [pid]);
        } finally {
          killer.release();
        }
        await new Promise((r) => setTimeout(r, 300)); // the socket error arrives while no query is running
        await tx.execute(sql`select 2`);
      })
      .then(
        () => undefined,
        (err: unknown) => err,
      );
    expect(failure).toBeDefined();
    expect(isConnectionError(failure)).toBe(true);

    // The dead client was discarded: the next query gets a fresh connection.
    const next = await t.db.execute(sql`select 1 as ok`);
    expect(next.rows[0]).toEqual({ ok: 1 });
  });
});

describe("a dropped connection during a request", () => {
  it("REST: 503 INTERNAL_ERROR with a try-again message, then the next request works", async () => {
    const token = await evalToken();
    const undo = dropQueries(/"users"/);
    let res;
    try {
      res = await request(t.app).get("/api/me/profile").set("Authorization", `Bearer ${token}`);
    } finally {
      undo();
    }
    expect(res.status).toBe(503);
    expect(res.body.code).toBe("INTERNAL_ERROR");
    expect(res.body.message).toMatch(/try again/i);
    expect(JSON.stringify(res.body)).not.toMatch(/ECONNRESET|select|postgres/i);

    const again = await request(t.app).get("/api/me/profile").set("Authorization", `Bearer ${token}`);
    expect(again.status).toBe(200);
  });

  it("MCP: the tool answers isError with INTERNAL_ERROR and a try-again message, then works again", async () => {
    const token = await evalToken();
    const call = () =>
      request(t.app)
        .post("/mcp")
        .set("Authorization", `Bearer ${token}`)
        .set("Accept", "application/json, text/event-stream")
        .send({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: {
            name: "search_restaurants",
            arguments: { query: null, max_price: null, limit: null, veg_only: null },
          },
        });
    const undo = dropQueries(/"restaurants"/);
    let res;
    try {
      res = await call();
    } finally {
      undo();
    }
    expect(res.status).toBe(200);
    expect(res.body.result.isError).toBe(true);
    expect(res.body.result.content[0].text).toMatch(/^INTERNAL_ERROR: .*try again/i);

    const again = await call();
    expect(again.body.result.isError).toBeFalsy();
  });
});
