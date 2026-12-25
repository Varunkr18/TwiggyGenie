import { eq } from "drizzle-orm";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { genieTurns } from "../db/schema.js";
import { testApp, testEmail } from "../test/app.js";
import { INTERNAL_KEY_MESSAGE, istDayStart } from "./genie.js";

const KEY = "test-internal-key-0123456789abcdef";
const KEY_HEADER = "X-Twiggy-Internal-Key";

// Each test runs on its own far-future day, so other rows in the shared test database never count.
let clock = new Date("2031-01-01T06:30:00Z");
let day = 0;
const t = testApp({
  now: () => clock,
  internalApiKey: KEY,
  genie: { userLimit: 3, userWindowMs: 10 * 60_000, dailyTurnCap: 5, evalDailyTurnCap: 4 },
});
/** Same app with INTERNAL_API_KEY unset: every turn call is refused. */
const noKey = testApp({ now: () => clock });
afterAll(async () => {
  await noKey.close();
  await t.close();
});
beforeEach(() => {
  day += 10; // far apart: a test may move its clock into the next day
  clock = new Date(Date.UTC(2031, 0, 1 + day, 6, 30));
});

async function newUser() {
  const res = await request(t.app).post("/api/auth/signup").send({
    email: testEmail(),
    password: "password1",
    name: "G",
    city: "Pune",
    diet: "veg",
  });
  expect(res.status).toBe(201);
  t.track(res.body.user.id);
  return { id: res.body.user.id as string, token: res.body.token as string };
}

/** A guest from the public eval route (guest_kind 'eval'). */
async function newEvalUser() {
  const res = await request(t.app).post("/api/eval/token").send({ diet: "veg", allergens: [], city: "Pune" });
  expect(res.status).toBe(200);
  const token = res.body.token as string;
  return { id: t.track(token), token };
}

const reserve = (token: string) =>
  request(t.app).post("/api/genie/turns").set("Authorization", `Bearer ${token}`).set(KEY_HEADER, KEY);
const patch = (id: string, token: string) =>
  request(t.app).patch(`/api/genie/turns/${id}`).set("Authorization", `Bearer ${token}`).set(KEY_HEADER, KEY);

const expectKeyRefused = (res: request.Response) => {
  expect(res.status).toBe(401);
  expect(res.body).toEqual({ code: "UNAUTHORIZED", message: INTERNAL_KEY_MESSAGE });
};

describe("internal key on /api/genie/turns (POST and PATCH)", () => {
  it("a user token alone, a wrong key or a key of another length is 401 UNAUTHORIZED; nothing is written", async () => {
    const u = await newUser();
    const { turn_id } = (await reserve(u.token)).body as { turn_id: string };
    const auth = { Authorization: `Bearer ${u.token}` };
    for (const key of [undefined, "x".repeat(KEY.length), `${KEY}x`, KEY.slice(0, 8), ""]) {
      const headers = key === undefined ? auth : { ...auth, [KEY_HEADER]: key };
      expectKeyRefused(await request(t.app).post("/api/genie/turns").set(headers));
      expectKeyRefused(await request(t.app).patch(`/api/genie/turns/${turn_id}`).set(headers).send({ input_tokens: 9 }));
    }
    const rows = await t.db.select().from(genieTurns).where(eq(genieTurns.userId, u.id));
    expect(rows).toHaveLength(1);
    expect(rows[0]?.inputTokens).toBeNull();
  });

  it("the right key with a user token works for POST and PATCH", async () => {
    const u = await newUser();
    const posted = await reserve(u.token);
    expect(posted.status).toBe(201);
    const patched = await patch(posted.body.turn_id as string, u.token).send({ input_tokens: 9 });
    expect(patched.status).toBe(200);
  });

  it("the right key without a user token is still 401 (the key never stands in for a user)", async () => {
    const res = await request(t.app).post("/api/genie/turns").set(KEY_HEADER, KEY);
    expect(res.status).toBe(401);
    expect(res.body.code).toBe("UNAUTHORIZED");
  });

  it("INTERNAL_API_KEY not configured: every call is refused, whatever key is sent", async () => {
    const res = await request(noKey.app).post("/api/eval/token").send({ diet: "veg", allergens: [], city: "Pune" });
    const token = res.body.token as string;
    noKey.track(token);
    for (const key of [undefined, KEY, ""]) {
      const base = request(noKey.app).post("/api/genie/turns").set("Authorization", `Bearer ${token}`);
      expectKeyRefused(await (key === undefined ? base : base.set(KEY_HEADER, key)));
    }
    expectKeyRefused(
      await request(noKey.app)
        .patch("/api/genie/turns/00000000-0000-4000-8000-000000000000")
        .set("Authorization", `Bearer ${token}`)
        .set(KEY_HEADER, KEY)
        .send({}),
    );
  });
});

describe("istDayStart", () => {
  it("is midnight India time (18:30 UTC the day before)", () => {
    expect(istDayStart(new Date("2031-01-05T06:30:00Z")).toISOString()).toBe("2031-01-04T18:30:00.000Z");
    expect(istDayStart(new Date("2031-01-05T18:29:59Z")).toISOString()).toBe("2031-01-04T18:30:00.000Z");
    expect(istDayStart(new Date("2031-01-05T18:30:00Z")).toISOString()).toBe("2031-01-05T18:30:00.000Z");
  });
});

describe("POST /api/genie/turns", () => {
  it("needs a token", async () => {
    const res = await request(t.app).post("/api/genie/turns").set(KEY_HEADER, KEY);
    expect(res.status).toBe(401);
    expect(res.body.code).toBe("UNAUTHORIZED");
  });

  it("per user: 3 turns in 10 minutes, then 429 RATE_LIMITED with a friendly next step; free again after the window", async () => {
    const { token } = await newUser();
    for (let i = 0; i < 3; i += 1) {
      const ok = await reserve(token);
      expect(ok.status).toBe(201);
      expect(ok.body.remaining_in_window).toBe(2 - i);
    }
    const limited = await reserve(token);
    expect(limited.status).toBe(429);
    expect(limited.body.code).toBe("RATE_LIMITED");
    expect(limited.body.message).toMatch(/3 messages in 10 minutes.*try again/);

    clock = new Date(clock.getTime() + 10 * 60_000 + 1000);
    expect((await reserve(token)).status).toBe(201);
  });

  it("daily cap across all users: the 6th turn of the day is refused for everyone, then resets at IST midnight", async () => {
    const users = await Promise.all([newUser(), newUser(), newUser()]);
    const order = [0, 0, 1, 1, 2];
    for (const u of order) expect((await reserve(users[u]!.token)).status).toBe(201);
    const capped = await reserve(users[2]!.token);
    expect(capped.status).toBe(429);
    expect(capped.body.code).toBe("RATE_LIMITED");
    expect(capped.body.message).toMatch(/resting for today/);

    clock = new Date(istDayStart(clock).getTime() + 24 * 60 * 60_000);
    expect((await reserve(users[2]!.token)).status).toBe(201);
  });

  it("parallel reservations never exceed the daily cap", async () => {
    const users = await Promise.all(Array.from({ length: 4 }, () => newUser()));
    const results = await Promise.all(
      [...users, ...users].map((u) => reserve(u.token)), // 8 tries, 2 per user (under the user limit), cap 5
    );
    expect(results.filter((r) => r.status === 201)).toHaveLength(5);
    expect(results.filter((r) => r.status === 429)).toHaveLength(3);
  });
});

describe("separate daily pools: public (cap 5) and eval guests (cap 4)", () => {
  it("eval turns never count toward the public cap; public turns never count toward the eval cap", async () => {
    const pub = await Promise.all([newUser(), newUser(), newUser()]);
    const ev = await Promise.all([newEvalUser(), newEvalUser()]);
    // Eval pool full first (4 turns, 2 per eval guest, under the user limit of 3).
    for (const u of [0, 0, 1, 1]) expect((await reserve(ev[u]!.token)).status).toBe(201);
    // The public pool is untouched: all 5 public turns still go through.
    for (const u of [0, 0, 1, 1, 2]) expect((await reserve(pub[u]!.token)).status).toBe(201);
    // Now both pools are full, each with its own message.
    const evCapped = await reserve(ev[1]!.token);
    expect(evCapped.status).toBe(429);
    expect(evCapped.body.code).toBe("RATE_LIMITED");
    expect(evCapped.body.message).toMatch(/eval daily limit is used up: 4 of 4 turns used today.*00:00 India time \(in 12 h 0 min\).*EVAL_DAILY_TURN_CAP/);
    expect(evCapped.body.message).not.toMatch(/resting for today/);
    const pubCapped = await reserve(pub[2]!.token);
    expect(pubCapped.status).toBe(429);
    expect(pubCapped.body.message).toMatch(/resting for today/);
    // A fresh eval guest is still refused (the pool is per day, not per user); both reset at IST midnight.
    expect((await reserve((await newEvalUser()).token)).status).toBe(429);
    clock = new Date(istDayStart(clock).getTime() + 24 * 60 * 60_000);
    expect((await reserve(ev[1]!.token)).status).toBe(201);
    expect((await reserve(pub[2]!.token)).status).toBe(201);
  });

  it("a full public pool does not block eval guests", async () => {
    const pub = await Promise.all([newUser(), newUser()]);
    for (const u of [0, 0, 0, 1, 1]) expect((await reserve(pub[u]!.token)).status).toBe(201);
    expect((await reserve(pub[1]!.token)).status).toBe(429);
    expect((await reserve((await newEvalUser()).token)).status).toBe(201);
  });

  it("parallel eval reservations never exceed the eval cap", async () => {
    const ev = await Promise.all(Array.from({ length: 3 }, () => newEvalUser()));
    const results = await Promise.all([...ev, ...ev].map((u) => reserve(u.token))); // 6 tries, cap 4
    expect(results.filter((r) => r.status === 201)).toHaveLength(4);
    expect(results.filter((r) => r.status === 429)).toHaveLength(2);
  });
});

describe("PATCH /api/genie/turns/:id", () => {
  it("records usage on the user's own turn; another user's turn is NOT_FOUND and unchanged", async () => {
    const a = await newUser();
    const b = await newUser();
    const { turn_id } = (await reserve(a.token)).body as { turn_id: string };
    const usage = {
      model: "test-model",
      input_tokens: 1200,
      cached_input_tokens: 1000,
      output_tokens: 80,
      cost_usd: 0.00008,
      tool_calls: 2,
      latency_ms: 2100,
    };
    const theirs = await request(t.app)
      .patch(`/api/genie/turns/${turn_id}`)
      .set("Authorization", `Bearer ${b.token}`)
      .set(KEY_HEADER, KEY)
      .send({ ...usage, input_tokens: 1 });
    expect(theirs.status).toBe(404);
    expect(theirs.body.code).toBe("NOT_FOUND");

    const mine = await request(t.app)
      .patch(`/api/genie/turns/${turn_id}`)
      .set("Authorization", `Bearer ${a.token}`)
      .set(KEY_HEADER, KEY)
      .send(usage);
    expect(mine.status).toBe(200);
    const [row] = await t.db.select().from(genieTurns).where(eq(genieTurns.id, turn_id));
    expect(row).toMatchObject({
      userId: a.id,
      model: "test-model",
      inputTokens: 1200,
      cachedInputTokens: 1000,
      outputTokens: 80,
      toolCalls: 2,
      latencyMs: 2100,
    });
    expect(row?.costUsd).toBeCloseTo(0.00008);
  });

  it("rejects a bad id and unknown fields", async () => {
    const a = await newUser();
    const bad = await request(t.app)
      .patch("/api/genie/turns/not-a-uuid")
      .set("Authorization", `Bearer ${a.token}`)
      .set(KEY_HEADER, KEY)
      .send({});
    expect(bad.status).toBe(400);
    const { turn_id } = (await reserve(a.token)).body as { turn_id: string };
    const extra = await request(t.app)
      .patch(`/api/genie/turns/${turn_id}`)
      .set("Authorization", `Bearer ${a.token}`)
      .set(KEY_HEADER, KEY)
      .send({ user_id: a.id });
    expect(extra.status).toBe(400);
    expect(extra.body.code).toBe("VALIDATION_ERROR");
  });
});
