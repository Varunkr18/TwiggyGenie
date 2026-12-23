import { EventEmitter } from "node:events";
import { describe, expect, it } from "vitest";
import type { Db } from "../db/index.js";
import { logAfterResponse, type PendingToolCall, settleToolLogs } from "./log.js";

/** A fake Db that records insert(...).values(rows). */
function fakeDb() {
  const inserted: unknown[][] = [];
  const db = {
    insert: () => ({
      values: async (rows: unknown[]) => {
        inserted.push(rows);
      },
    }),
  } as unknown as Db;
  return { db, inserted };
}

const entry: PendingToolCall = {
  userId: "u1",
  tool: "view_cart",
  args: {},
  resultCode: "OK",
};

describe("logAfterResponse (tool_calls after the response, kept alive with waitUntil)", () => {
  it("registers the insert with keepAlive at once, but writes only after the response finishes", async () => {
    const res = new EventEmitter();
    const { db, inserted } = fakeDb();
    const kept: Promise<unknown>[] = [];
    const entries: PendingToolCall[] = [];

    logAfterResponse(res, () => db, entries, performance.now(), (p) => kept.push(p));
    expect(kept).toHaveLength(1); // waitUntil is called while the request is still in scope

    entries.push(entry); // a tool call made later in the same request still counts
    await new Promise((r) => setTimeout(r, 5));
    expect(inserted).toHaveLength(0); // nothing written before the response is sent

    res.emit("finish");
    res.emit("close");
    await kept[0];
    expect(inserted).toHaveLength(1);
    expect(inserted[0]).toMatchObject([{ userId: "u1", tool: "view_cart", resultCode: "OK" }]);
  });

  it("writes nothing for a request without tool calls, and settleToolLogs waits for pending writes", async () => {
    const res = new EventEmitter();
    const { db, inserted } = fakeDb();
    logAfterResponse(res, () => db, [], performance.now(), () => {});
    res.emit("close");
    await settleToolLogs();
    expect(inserted).toHaveLength(0);
  });
});
