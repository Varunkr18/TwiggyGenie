import { eq, inArray } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { testApp } from "../test/app.js";
import { createUserWithProfile } from "../users/service.js";
import { cleanupGuests, evalTurnsRefusal, parseEvalReport } from "./eval-cleanup.js";
import { journalUpTo } from "./migrate.js";
import { type GuestKind, genieTurns, users } from "./schema.js";

const t = testApp();
afterAll(() => t.close());

const HOUR = 3_600_000;
const now = Date.now();
const old = new Date(now - 48 * HOUR);
const cutoff = new Date(now - 24 * HOUR);
const lastTurnAt = new Date(now - 30 * HOUR);

/** A guest created 48 h ago, optionally with one genie turn 30 h ago. */
async function guest(kind: GuestKind, withTurn: boolean): Promise<string> {
  const user = await createUserWithProfile(t.db, {
    email: null,
    passwordHash: null,
    name: null,
    guestKind: kind,
    profile: { city: "Bengaluru", diet: "veg", allergens: [], budget: 500 },
  });
  const id = t.track(user!.id);
  await t.db.update(users).set({ createdAt: old }).where(eq(users.id, id));
  if (withTurn) await t.db.insert(genieTurns).values({ userId: id, createdAt: lastTurnAt, costUsd: 0.002 });
  return id;
}

async function alive(ids: string[]): Promise<Set<string>> {
  const rows = await t.db.select({ id: users.id }).from(users).where(inArray(users.id, ids));
  return new Set(rows.map((r) => r.id));
}

const report = (userIds: string[], generatedAt = new Date(now)) => ({ generatedAt, userIds: new Set(userIds) });

describe("parseEvalReport", () => {
  const ok = { generated_at: "2026-12-25T10:00:00Z", totals: { turns: 12, cost_usd: 0.04 }, user_ids: ["a"] };

  it("reads generated_at and user_ids from a results-vN.json with totals", () => {
    const r = parseEvalReport("results-v1.json", JSON.stringify(ok));
    expect(r.generatedAt.toISOString()).toBe("2026-12-25T10:00:00.000Z");
    expect([...r.userIds]).toEqual(["a"]);
  });

  it("accepts the hold-out report and a partial run's report", () => {
    for (const name of ["results-holdout.json", "results-holdout-after-fix.json", "results-v2-partial.json", "results-v3-old-api.json"])
      expect([...parseEvalReport(name, JSON.stringify(ok)).userIds]).toEqual(["a"]);
  });

  it("refuses a report without the totals, a time or a user list, or with another name", () => {
    const bad = (o: object, name = "results-v1.json") => () => parseEvalReport(name, JSON.stringify(o));
    expect(bad({ ...ok, totals: { turns: 12 } })).toThrow(/totals\.turns and totals\.cost_usd/);
    expect(bad({ ...ok, totals: { turns: 12, cost_usd: "0.04" } })).toThrow(/totals/);
    expect(bad({ ...ok, generated_at: "soon" })).toThrow(/generated_at/);
    expect(bad({ ...ok, user_ids: [1] })).toThrow(/user_ids/);
    expect(bad(ok, "notes.json")).toThrow(/results-vN\.json/);
    expect(() => parseEvalReport("results-v2.json", "{")).toThrow(/not valid JSON/);
  });
});

describe("cleanupGuests", () => {
  it("keeps eval guests with genie_turns until a report covers them; demo and turn-less guests go", async () => {
    const evalTurns = await guest("eval", true);
    const evalNoTurns = await guest("eval", false);
    const demoTurns = await guest("demo", true);
    const demoNoTurns = await guest("demo", false);
    const ids = [evalTurns, evalNoTurns, demoTurns, demoNoTurns];

    const dry = await cleanupGuests(t.db, { cutoff, report: null, dryRun: true });
    expect(dry.keptForReport).toBeGreaterThanOrEqual(1);
    expect(await alive(ids)).toEqual(new Set(ids));

    await cleanupGuests(t.db, { cutoff, report: null, dryRun: false });
    expect(await alive(ids)).toEqual(new Set([evalTurns]));
    expect(await t.db.select().from(genieTurns).where(eq(genieTurns.userId, evalTurns))).toHaveLength(1);
  });

  it("a report must list the user and be newer than its last turn", async () => {
    const listed = await guest("eval", true);
    const unlisted = await guest("eval", true);
    const stale = await guest("eval", true);

    await cleanupGuests(t.db, { cutoff, report: report([stale], new Date(lastTurnAt.getTime() - HOUR)), dryRun: false });
    expect(await alive([listed, unlisted, stale])).toEqual(new Set([listed, unlisted, stale]));

    await cleanupGuests(t.db, { cutoff, report: report([listed]), dryRun: false });
    expect(await alive([listed, unlisted, stale])).toEqual(new Set([unlisted, stale]));
  });

  it("leaves guests newer than the cutoff and real accounts alone", async () => {
    const fresh = await guest("demo", false);
    await t.db.update(users).set({ createdAt: new Date(now - HOUR) }).where(eq(users.id, fresh));
    await cleanupGuests(t.db, { cutoff, report: null, dryRun: false });
    expect(await alive([fresh])).toEqual(new Set([fresh]));
  });

  it("the database refuses a guest_kind that disagrees with is_eval_user", async () => {
    const id = await guest("demo", false);
    await expect(t.db.update(users).set({ guestKind: null }).where(eq(users.id, id))).rejects.toThrow();
    await expect(t.db.update(users).set({ isEvalUser: false }).where(eq(users.id, id))).rejects.toThrow();
  });
});

describe("evalTurnsRefusal (delete-test-account)", () => {
  it("refuses only an eval guest with turns, unless forced", () => {
    expect(evalTurnsRefusal("eval", 3, false)).toMatch(/3 genie turn\(s\).*--force/);
    expect(evalTurnsRefusal("eval", 3, true)).toBeNull();
    expect(evalTurnsRefusal("eval", 0, false)).toBeNull();
    expect(evalTurnsRefusal("demo", 3, false)).toBeNull();
    expect(evalTurnsRefusal(null, 3, false)).toBeNull();
  });
});

describe("journalUpTo (db:migrate --to)", () => {
  const journal = { version: "7", entries: [{ tag: "0002_genie_turns" }, { tag: "0003_guest_kind" }, { tag: "0004_guest_kind_check" }] };

  it("keeps the migrations up to and including the tag", () => {
    expect(journalUpTo(journal, "0003_guest_kind").entries.map((e) => e.tag)).toEqual(["0002_genie_turns", "0003_guest_kind"]);
    expect(journalUpTo(journal, "0003_guest_kind").version).toBe("7");
  });

  it("refuses an unknown tag", () => {
    expect(() => journalUpTo(journal, "0003")).toThrow(/not a migration tag/);
  });
});
