// M10 routes: GET /api/orders/:id/stream (SSE), GET /api/me, GET /api/me/usual, POST /api/demo/guest.
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { testApp } from "../test/app.js";

const INTERNAL_KEY = "test-internal-key-0123456789abcdef-xyz";
let clock = new Date("2026-12-23T06:30:00Z");
const t = testApp({ now: () => clock, internalApiKey: INTERNAL_KEY });
afterAll(() => t.close());

const PROFILE = { diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 1000 };

async function evalUser() {
  const res = await request(t.app).post("/api/eval/token").send(PROFILE);
  t.track(res.body.token);
  return res.body.token as string;
}

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

async function placeD0001(token: string): Promise<string> {
  await request(t.app).post("/api/cart/items").set(auth(token)).send({ dish_id: "D0001" });
  const preview = await request(t.app).post("/api/orders/preview").set(auth(token));
  const order = await request(t.app)
    .post("/api/orders")
    .set(auth(token))
    .send({ confirmation_id: preview.body.confirmation_id });
  expect(order.status).toBe(201);
  return order.body.order_id as string;
}

/** Parses an SSE body into events. */
function sse(text: string) {
  return text
    .split("\n\n")
    .filter((b) => b.includes("event:"))
    .map((b) => ({
      event: /event: (.*)/.exec(b)![1],
      data: JSON.parse(/data: (.*)/.exec(b)![1]!),
    }));
}

describe("GET /api/orders/:id/stream", () => {
  it("streams a delivered order as status + done, with SSE headers and a retry line", async () => {
    const token = await evalUser();
    const placed = clock;
    const orderId = await placeD0001(token);
    clock = new Date(placed.getTime() + 3 * 60 * 60_000);
    const res = await request(t.app)
      .get(`/api/orders/${orderId}/stream`)
      .set(auth(token))
      .buffer(true)
      .parse((r, cb) => {
        let body = "";
        r.on("data", (c: Buffer) => (body += c.toString()));
        r.on("end", () => cb(null, body));
      });
    clock = placed;
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/^text\/event-stream/);
    expect(res.headers["cache-control"]).toContain("no-store");
    expect(res.body as string).toMatch(/^retry: 2000\n\n/);
    const events = sse(res.body as string);
    expect(events.map((e) => e.event)).toEqual(["status", "done"]);
    expect(events[0]!.data).toMatchObject({ order_id: orderId, status: "DELIVERED", eta_remaining_minutes: 0 });
    expect(events[0]!.data.timeline).toHaveLength(5);
  });

  it("another user's order → 404 ORDER_NOT_FOUND (JSON, not a stream); no token → 401", async () => {
    const owner = await evalUser();
    const orderId = await placeD0001(owner);
    const other = await evalUser();
    const res = await request(t.app).get(`/api/orders/${orderId}/stream`).set(auth(other));
    expect(res.status).toBe(404);
    expect(res.body.code).toBe("ORDER_NOT_FOUND");
    expect((await request(t.app).get(`/api/orders/${orderId}/stream`)).status).toBe(401);
    const bad = await request(t.app).get("/api/orders/not-a-uuid/stream").set(auth(owner));
    expect(bad.body.code).toBe("ORDER_NOT_FOUND");
  });
});

describe("GET /api/me and /api/me/usual", () => {
  it("/api/me gives the name (null for guests) and the profile", async () => {
    const token = await evalUser();
    const res = await request(t.app).get("/api/me").set(auth(token));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ name: null, profile: { city: "Bengaluru", diet: "veg" } });
  });

  it("a fresh eval-token user has no orders and no usual (the judges' path is unchanged)", async () => {
    const token = await evalUser();
    expect((await request(t.app).get("/api/orders").set(auth(token))).body.orders).toEqual([]);
    expect((await request(t.app).get("/api/me/usual").set(auth(token))).body).toEqual({ usual: null });
  });
});

describe("POST /api/demo/guest", () => {
  it("needs the internal key: missing or wrong → 403 FORBIDDEN", async () => {
    const none = await request(t.app).post("/api/demo/guest").send(PROFILE);
    expect(none.status).toBe(403);
    expect(none.body.code).toBe("FORBIDDEN");
    const wrong = await request(t.app)
      .post("/api/demo/guest")
      .set("X-Twiggy-Internal-Key", "nope")
      .send(PROFILE);
    expect(wrong.status).toBe(403);
  });

  it("creates a guest with delivered past orders and a usual", async () => {
    const res = await request(t.app)
      .post("/api/demo/guest")
      .set("X-Twiggy-Internal-Key", INTERNAL_KEY)
      .send({ diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 });
    expect(res.status).toBe(201);
    expect(Object.keys(res.body)).toEqual(["token"]);
    const token = res.body.token as string;
    const id = t.track(token);
    const row = await t.db.query.users.findFirst({ where: (u, { eq }) => eq(u.id, id) });
    expect(row).toMatchObject({ isEvalUser: true, guestKind: "demo", email: null });
    const list = await request(t.app).get("/api/orders").set(auth(token));
    expect(list.body.orders.length).toBeGreaterThanOrEqual(2);
    expect(list.body.orders.every((o: { status: string }) => o.status === "DELIVERED")).toBe(true);
    const usual = await request(t.app).get("/api/me/usual").set(auth(token));
    expect(usual.body.usual).toMatchObject({ times_ordered: 2 });
    expect(usual.body.usual.dish.name).toEqual(expect.any(String));
  });

  it("is refused when the API has no INTERNAL_API_KEY", async () => {
    const bare = testApp();
    try {
      const res = await request(bare.app)
        .post("/api/demo/guest")
        .set("X-Twiggy-Internal-Key", INTERNAL_KEY)
        .send(PROFILE);
      expect(res.status).toBe(403);
    } finally {
      await bare.close();
    }
  });
});
