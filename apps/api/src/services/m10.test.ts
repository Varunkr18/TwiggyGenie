// M10 services: the order stream (fake clock + injected sleep), "your usual" and the seeded past orders.
import type { OrderStatus } from "@twiggy/shared";
import { addToCartInputSchema } from "@twiggy/shared";
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { orderItems, orders } from "../db/schema.js";
import { orderCount, seedPastOrders } from "../db/past-orders.js";
import { dishViolation } from "../guardrails/index.js";
import { START, commerceHarness } from "../test/commerce.js";
import type { AuthUser } from "../users/service.js";
import { findDish, toGuardDish, toGuardProfile } from "./data.js";
import type { OrderStreamEvent } from "./order-stream.js";

const h = commerceHarness();
afterAll(() => h.close());
beforeEach(() => h.setNow(new Date(START)));

/** Adds D0001 (R001, Bengaluru) and places the order. */
async function placeOrder(user: AuthUser): Promise<string> {
  await h.commerce.addToCart(user, addToCartInputSchema.parse({ dish_id: "D0001" }));
  const preview = await h.commerce.preview(user);
  return (await h.commerce.place(user, { confirmation_id: preview.confirmation_id, user_reconfirmed: false }))
    .order_id;
}

/** Runs the stream with a sleep that moves the fake clock. Returns the events in order. */
async function runStream(
  user: AuthUser,
  orderId: string,
  opts: { maxMs?: number; heartbeatMs?: number; onSleep?: (n: number) => Promise<void> } = {},
) {
  const events: { event: string; data: OrderStreamEvent & { status: OrderStatus } }[] = [];
  let sleeps = 0;
  const first = await h.commerce.track(user, orderId);
  await h.commerce.streamOrder(user, orderId, first, {
    send: (event, data) => events.push({ event, data: data as never }),
    sleep: async (ms) => {
      sleeps += 1;
      h.setNow(new Date(h.now().getTime() + ms));
      await opts.onSleep?.(sleeps);
    },
    isClosed: () => false,
    maxMs: opts.maxMs,
    heartbeatMs: opts.heartbeatMs,
  });
  return events;
}

const statuses = (events: Awaited<ReturnType<typeof runStream>>) => [
  ...new Set(events.filter((e) => e.event === "status").map((e) => e.data.status)),
];

describe("order stream (SSE service)", () => {
  it("walks PLACED → DELIVERED in order, then sends done", async () => {
    const user = await h.user();
    const orderId = await placeOrder(user);
    const events = await runStream(user, orderId, { maxMs: 3 * 60 * 60_000, heartbeatMs: 10 * 60_000 });
    expect(statuses(events)).toEqual(["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"]);
    expect(events.at(-1)).toMatchObject({ event: "done", data: { order_id: orderId, status: "DELIVERED" } });
    const delivered = events.find((e) => e.data.status === "DELIVERED")!;
    expect(delivered.data.eta_remaining_minutes).toBe(0);
    expect(Date.parse(delivered.data.server_now)).toBeGreaterThan(0);
  });

  it("closes at maxMs (240 s by default) without done; the client reconnects", async () => {
    const user = await h.user();
    const orderId = await placeOrder(user);
    const events = await runStream(user, orderId);
    expect(events.some((e) => e.event === "done")).toBe(false);
    expect(h.now().getTime() - START.getTime()).toBeLessThanOrEqual(240_000 + 15_000);
    expect(statuses(events)).toEqual(["PLACED", "ACCEPTED", "PREPARING"]);
  });

  it("a cancel during the stream shows CANCELLED, then done", async () => {
    const user = await h.user();
    const orderId = await placeOrder(user);
    const events = await runStream(user, orderId, {
      maxMs: 60 * 60_000,
      onSleep: async (n) => {
        if (n === 2) await h.commerce.cancel(user, orderId);
      },
    });
    expect(events.at(-2)?.data.status).toBe("CANCELLED");
    expect(events.at(-1)).toMatchObject({ event: "done", data: { status: "CANCELLED" } });
  });
});

describe("your usual", () => {
  it("is null with fewer than 2 orders", async () => {
    const user = await h.user();
    expect(await h.commerce.usual(user)).toBeNull();
    await placeOrder(user);
    expect(await h.commerce.usual(user)).toBeNull();
  });

  it("is the most frequent restaurant and dish; cancelled orders do not count", async () => {
    const user = await h.user();
    await placeOrder(user);
    await placeOrder(user);
    expect(await h.commerce.usual(user)).toMatchObject({
      restaurant: { restaurant_id: "R001" },
      dish: { dish_id: "D0001" },
      times_ordered: 2,
    });
    const other = await h.user();
    await h.commerce.cancel(other, await placeOrder(other));
    await placeOrder(other);
    expect(await h.commerce.usual(other)).toBeNull();
  });

  it("skips a dish the current profile no longer allows", async () => {
    const user = await h.user();
    await placeOrder(user);
    await placeOrder(user);
    // D0001 is not jain-friendly: after a diet change it is no longer offered.
    const jain: AuthUser = { ...user, profile: { ...user.profile, diet: "jain" } };
    expect(await h.commerce.usual(jain)).toBeNull();
  });
});

describe("seeded past orders (demo users only)", () => {
  for (const profile of [
    { diet: "veg" as const, allergens: ["peanut"], city: "Bengaluru" as const, budget: 500 },
    { diet: "jain" as const, allergens: ["gluten"], city: "Mumbai" as const, budget: 400 },
    { diet: "nonveg" as const, allergens: ["shellfish"], city: "Hyderabad" as const, budget: 800 },
  ])
    it(`${profile.diet} in ${profile.city}: delivered, safe, within budget, and a usual exists`, async () => {
      const user = await h.user(profile);
      expect(await seedPastOrders(h.db, user, h.now())).toBeGreaterThanOrEqual(2);
      const rows = await h.db.select().from(orders).where(eq(orders.userId, user.id));
      for (const o of rows) {
        expect(o.total).toBeLessThanOrEqual(profile.budget);
        expect(o.placedAt.getTime() + o.etaMinutes * 60_000).toBeLessThan(h.now().getTime());
        const items = await h.db.select().from(orderItems).where(eq(orderItems.orderId, o.id));
        for (const i of items) {
          const dish = await findDish(h.db, i.dishId);
          expect(dishViolation(toGuardDish(dish!), toGuardProfile(user))).toBeNull();
        }
      }
      const listed = await h.commerce.listOrders(user);
      expect(listed.orders.every((o) => o.status === "DELIVERED")).toBe(true);
      const usual = await h.commerce.usual(user);
      expect(usual?.times_ordered).toBe(2);
      expect(await orderCount(h.db, user.id)).toBe(rows.length);
    });
});
