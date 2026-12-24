import { eq } from "drizzle-orm";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { genieTurns } from "../db/schema.js";
import { testApp, testEmail } from "../test/app.js";
import { istDayStart } from "./genie.js";

// Each test runs on its own far-future day, so other rows in the shared test database never count.
let clock = new Date("2031-01-01T06:30:00Z");
let day = 0;
const t = testApp({
  now: () => clock,
  genie: { userLimit: 3, userWindowMs: 10 * 60_000, dailyTurnCap: 5 },
});
afterAll(() => t.close());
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

const reserve = (token: string) =>
  request(t.app).post("/api/genie/turns").set("Authorization", `Bearer ${token}`);

describe("istDayStart", () => {
  it("is midnight India time (18:30 UTC the day before)", () => {
    expect(istDayStart(new Date("2031-01-05T06:30:00Z")).toISOString()).toBe("2031-01-04T18:30:00.000Z");
    expect(istDayStart(new Date("2031-01-05T18:29:59Z")).toISOString()).toBe("2031-01-04T18:30:00.000Z");
    expect(istDayStart(new Date("2031-01-05T18:30:00Z")).toISOString()).toBe("2031-01-05T18:30:00.000Z");
  });
});

describe("POST /api/genie/turns", () => {
  it("needs a token", async () => {
    const res = await request(t.app).post("/api/genie/turns");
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
      .send({ ...usage, input_tokens: 1 });
    expect(theirs.status).toBe(404);
    expect(theirs.body.code).toBe("NOT_FOUND");

    const mine = await request(t.app)
      .patch(`/api/genie/turns/${turn_id}`)
      .set("Authorization", `Bearer ${a.token}`)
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
      .send({});
    expect(bad.status).toBe(400);
    const { turn_id } = (await reserve(a.token)).body as { turn_id: string };
    const extra = await request(t.app)
      .patch(`/api/genie/turns/${turn_id}`)
      .set("Authorization", `Bearer ${a.token}`)
      .send({ user_id: a.id });
    expect(extra.status).toBe(400);
    expect(extra.body.code).toBe("VALIDATION_ERROR");
  });
});
