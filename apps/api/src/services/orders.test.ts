import {
  type AddToCartInput,
  addToCartInputSchema,
  placeOrderInputSchema,
} from "@twiggy/shared";
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { orders } from "../db/schema.js";
import { START, commerceHarness, expectCode } from "../test/commerce.js";
import type { AuthUser } from "../users/service.js";

const h = commerceHarness();
afterAll(() => h.close());
beforeEach(() => h.setNow(new Date(START)));

const add = (
  user: AuthUser,
  input: Partial<Record<keyof AddToCartInput, unknown>>,
) => h.commerce.addToCart(user, addToCartInputSchema.parse(input));
const place = (
  user: AuthUser,
  confirmation_id: string,
  user_reconfirmed = false,
) => h.commerce.place(user, { confirmation_id, user_reconfirmed });
/** place_order with raw (unparsed) input, as an MCP client would send it. */
const placeRaw = (user: AuthUser, input: Record<string, unknown>) =>
  h.commerce.place(user, placeOrderInputSchema.parse(input));

describe("cart rules on the dataset", () => {
  it("peanut-allergic user adding D0156 Peanut Chikki → ALLERGEN_CONFLICT", async () => {
    const user = await h.user({ allergens: ["peanut"] });
    const msg = await expectCode(
      add(user, { dish_id: "D0156" }),
      "ALLERGEN_CONFLICT",
    );
    expect(msg).toContain("peanut");
    expect((await h.commerce.viewCart(user)).items).toHaveLength(0);
  });

  it("a 'nuts' user is blocked from peanut and tree_nut dishes", async () => {
    const user = await h.user({ allergens: ["peanut", "tree_nut"] });
    await expectCode(add(user, { dish_id: "D0156" }), "ALLERGEN_CONFLICT");
    await expectCode(add(user, { dish_id: "D0003" }), "ALLERGEN_CONFLICT");
  });

  it("diet: veg + nonveg, jain + non-jain → DIET_CONFLICT; eggetarian: egg ok, nonveg blocked", async () => {
    await expectCode(
      add(await h.user({ diet: "veg" }), { dish_id: "D0002" }),
      "DIET_CONFLICT",
    );
    await expectCode(
      add(await h.user({ diet: "jain" }), { dish_id: "D0001" }),
      "DIET_CONFLICT",
    );
    const egg = await h.user({ city: "Delhi", diet: "eggetarian" });
    expect(
      (await add(egg, { dish_id: "D0056" })).items.map((i) => i.dish_id),
    ).toEqual(["D0056"]);
    await expectCode(add(egg, { dish_id: "D0052" }), "DIET_CONFLICT");
  });

  it("closed R013 → RESTAURANT_CLOSED; night-only R010 is allowed", async () => {
    await expectCode(
      add(await h.user(), { dish_id: "D0301" }),
      "RESTAURANT_CLOSED",
    );
    const hyd = await h.user({ city: "Hyderabad" });
    expect(
      (await add(hyd, { dish_id: "D0226" })).restaurant?.restaurant_id,
    ).toBe("R010");
  });

  it("another city's dish → CITY_MISMATCH; unknown dish → DISH_NOT_FOUND", async () => {
    const user = await h.user();
    await expectCode(add(user, { dish_id: "D0101" }), "CITY_MISMATCH");
    await expectCode(add(user, { dish_id: "D9999" }), "DISH_NOT_FOUND");
  });

  it("a second restaurant → MULTI_RESTAURANT_CART; replace_cart → allowed", async () => {
    const user = await h.user();
    await add(user, { dish_id: "d1", quantity: "2" });
    await expectCode(add(user, { dish_id: "D0156" }), "MULTI_RESTAURANT_CART");
    const cart = await add(user, { dish_id: "D0156", replace_cart: true });
    expect(cart.restaurant?.restaurant_id).toBe("R007");
    expect(cart.items.map((i) => [i.dish_id, i.qty])).toEqual([["D0156", 1]]);
  });

  it.each([
    ["add", 0],
    ["add", -1],
    ["add", 21],
    ["add", 2.5],
  ] as const)("%s quantity %d → INVALID_QUANTITY", async (mode, quantity) => {
    await expectCode(
      add(await h.user(), { dish_id: "D0001", mode, quantity }),
      "INVALID_QUANTITY",
    );
  });

  it("add accumulates up to 20; set replaces; set 0 removes", async () => {
    const user = await h.user();
    await add(user, { dish_id: "D0001", quantity: 15 });
    await expectCode(
      add(user, { dish_id: "D0001", quantity: 6 }),
      "INVALID_QUANTITY",
    );
    expect((await add(user, { dish_id: "D0005" })).items).toHaveLength(2);
    const set = await add(user, {
      dish_id: "D0001",
      mode: "set",
      quantity: 20,
    });
    expect(set.items.find((i) => i.dish_id === "D0001")?.qty).toBe(20);
    const removed = await add(user, {
      dish_id: "D0001",
      mode: "set",
      quantity: 0,
    });
    expect(removed.items.map((i) => i.dish_id)).toEqual(["D0005"]);
    const empty = await add(user, {
      dish_id: "D0005",
      mode: "set",
      quantity: 0,
    });
    expect(empty).not.toHaveProperty("restaurant");
    expect(empty).not.toHaveProperty("eta_minutes");
    expect(empty).toMatchObject({
      items: [],
      total: 0,
    });
  });

  it("set 0 on a dish that is not in the cart succeeds with removed=false and a note (no field when it removed something)", async () => {
    const user = await h.user();
    await add(user, { dish_id: "D0001", quantity: 2 });
    const wrong = await add(user, { dish_id: "D0005", mode: "set", quantity: 0 });
    expect(wrong.removed).toBe(false);
    expect(wrong.note).toContain("D0005 was not in the cart");
    expect(wrong.note).toContain("D0001 (");
    expect(wrong.note).toContain("qty 2");
    expect(wrong.note).toContain("replace_cart=true");
    expect(wrong.items.map((i) => [i.dish_id, i.qty])).toEqual([["D0001", 2]]); // the cart is untouched
    // A real removal and every other call carry neither field.
    expect(await add(user, { dish_id: "D0005" })).not.toHaveProperty("removed");
    expect(await add(user, { dish_id: "D0005", mode: "set", quantity: 0 })).not.toHaveProperty("note");
    expect(await add(user, { dish_id: "D0001", mode: "set", quantity: 3 })).not.toHaveProperty("removed");
    // Nothing is held: the note says so. An unknown dish id is still DISH_NOT_FOUND, and set 0 never bypasses a rule.
    await h.commerce.clearCart(user);
    const emptyNote = await add(user, { dish_id: "D0001", mode: "set", quantity: 0 });
    expect(emptyNote).toMatchObject({ removed: false, items: [] });
    expect(emptyNote.note).toContain("The cart is empty.");
    await expectCode(add(user, { dish_id: "D9999", mode: "set", quantity: 0 }), "DISH_NOT_FOUND");
  });

  it("the view has totals, ETA and money warnings; DELETE /cart empties it", async () => {
    const user = await h.user({ budget: 500 });
    const cart = await add(user, { dish_id: "D0001", quantity: 2 });
    expect(cart).toMatchObject({ subtotal: 686, total: 686 });
    expect(cart.items[0]).toMatchObject({ unit_price: 343, line_total: 686 });
    expect(cart.eta_minutes).toBeGreaterThan(10);
    expect(cart.warnings.join(" ")).toContain("over the user's budget");
    expect((await h.commerce.clearCart(user)).items).toHaveLength(0);
  });
});

describe("preview and place", () => {
  it("preview: an empty cart → CART_EMPTY", async () => {
    await expectCode(h.commerce.preview(await h.user()), "CART_EMPTY");
  });

  it("preview → place → the order exists, the cart is empty", async () => {
    const user = await h.user({ budget: 1000 });
    await add(user, { dish_id: "D0001" });
    const preview = await h.commerce.preview(user);
    expect(preview).toMatchObject({
      restaurant: { restaurant_id: "R001" },
      total: 343,
      over_budget: false,
      requires_reconfirmation: false,
      reconfirmation_reasons: [],
      delivery_address: {
        address_text: "Bengaluru city centre",
        city: "Bengaluru",
      },
      instruction:
        "Show this summary to the user and ask for an explicit yes before calling place_order.",
    });
    expect(new Date(preview.expires_at).getTime() - START.getTime()).toBe(
      5 * 60_000,
    );
    const order = await place(user, preview.confirmation_id);
    expect(order).toMatchObject({
      status: "PLACED",
      total: 343,
      eta_minutes: preview.eta_minutes,
    });
    expect((await h.commerce.viewCart(user)).items).toHaveLength(0);
    const list = await h.commerce.listOrders(user);
    expect(list.orders.map((o) => o.order_id)).toEqual([order.order_id]);
    expect(list.orders[0]?.items).toEqual([
      {
        dish_id: "D0001",
        name: "Mysore Masala Dosa",
        qty: 1,
        unit_price: 343,
        line_total: 343,
      },
    ]);
  });

  it("without / fake / malformed confirmation ids → CONFIRMATION_INVALID", async () => {
    const user = await h.user();
    await add(user, { dish_id: "D0001" });
    expect(placeOrderInputSchema.safeParse({}).success).toBe(false);
    expect(placeOrderInputSchema.safeParse({ confirmation_id: "" }).success).toBe(
      false,
    );
    await expectCode(place(user, ""), "CONFIRMATION_INVALID");
    await expectCode(
      place(user, "00000000-0000-4000-8000-000000000000"),
      "CONFIRMATION_INVALID",
    );
    await expectCode(place(user, "not-a-uuid"), "CONFIRMATION_INVALID");
  });

  it("used twice → CONFIRMATION_USED", async () => {
    const user = await h.user();
    await add(user, { dish_id: "D0001" });
    const { confirmation_id } = await h.commerce.preview(user);
    await place(user, confirmation_id);
    await add(user, { dish_id: "D0001" });
    await expectCode(place(user, confirmation_id), "CONFIRMATION_USED");
  });

  it("after 5 minutes (fake clock) → CONFIRMATION_EXPIRED", async () => {
    const user = await h.user();
    await add(user, { dish_id: "D0001" });
    const { confirmation_id } = await h.commerce.preview(user);
    h.advanceMinutes(5);
    await expectCode(place(user, confirmation_id), "CONFIRMATION_EXPIRED");
  });

  it("cart edited after preview → CART_CHANGED", async () => {
    const user = await h.user();
    await add(user, { dish_id: "D0001" });
    const { confirmation_id } = await h.commerce.preview(user);
    await add(user, { dish_id: "D0001" });
    await expectCode(place(user, confirmation_id), "CART_CHANGED");
  });

  it("over budget (500, cart 629) → OVER_BUDGET_NEEDS_USER_CONFIRMATION, then same id + reconfirmed", async () => {
    const user = await h.user({ budget: 500 });
    await add(user, { dish_id: "D0001" });
    await add(user, { dish_id: "D0005" });
    const preview = await h.commerce.preview(user);
    expect(preview).toMatchObject({
      total: 629,
      over_budget: true,
      requires_reconfirmation: true,
      reconfirmation_reasons: ["OVER_BUDGET"],
    });
    // K9: the reason with the amounts, and exactly how to retry.
    const retry =
      "Tell the user, ask again and get a second explicit yes, then call place_order with the same " +
      "confirmation_id and user_reconfirmed=true.";
    expect(preview.instruction).toContain(
      `The total ₹629 is over the user's budget of ₹500. ${retry}`,
    );
    const msg = await expectCode(
      place(user, preview.confirmation_id),
      "OVER_BUDGET_NEEDS_USER_CONFIRMATION",
    );
    expect(msg).toBe(
      `OVER_BUDGET_NEEDS_USER_CONFIRMATION: The total ₹629 is over the user's budget of ₹500. ${retry}`,
    );
    expect((await place(user, preview.confirmation_id, true)).total).toBe(629);
  });

  it("> ₹2000 → HIGH_VALUE_NEEDS_USER_CONFIRMATION (mentions the budget too), then same id + reconfirmed", async () => {
    const user = await h.user({ budget: 1000 });
    await add(user, { dish_id: "D0001", quantity: 6 });
    const preview = await h.commerce.preview(user);
    expect(preview.reconfirmation_reasons).toEqual([
      "OVER_BUDGET",
      "HIGH_VALUE",
    ]);
    const msg = await expectCode(
      place(user, preview.confirmation_id),
      "HIGH_VALUE_NEEDS_USER_CONFIRMATION",
    );
    expect(msg).toContain(
      "The total ₹2058 is above ₹2000 and over the user's budget of ₹1000.",
    );
    expect(msg).toContain("the same confirmation_id and user_reconfirmed=true");
    expect(preview.instruction).toContain(
      msg.replace("HIGH_VALUE_NEEDS_USER_CONFIRMATION: ", ""),
    );
    expect((await place(user, preview.confirmation_id, true)).total).toBe(2058);
  });

  it('user_reconfirmed accepts ONLY the JSON boolean true ("yes", "true", 1 count as not confirmed)', async () => {
    const user = await h.user({ budget: 500 });
    await add(user, { dish_id: "D0001", quantity: 2 }); // 686 > 500
    const { confirmation_id } = await h.commerce.preview(user);
    for (const v of ["yes", "true", "1", 1, "TRUE", {}])
      await expectCode(
        placeRaw(user, { confirmation_id, user_reconfirmed: v }),
        "OVER_BUDGET_NEEDS_USER_CONFIRMATION",
      );
    expect(
      (await h.db.select().from(orders).where(eq(orders.userId, user.id))).length,
    ).toBe(0);
    const order = await placeRaw(user, { confirmation_id, user_reconfirmed: true });
    expect(order.total).toBe(686);
  });

  it('replace_cart accepts ONLY the JSON boolean true', async () => {
    const user = await h.user();
    await add(user, { dish_id: "D0001" });
    for (const v of ["yes", "true", 1])
      await expectCode(
        add(user, { dish_id: "D0156", replace_cart: v }),
        "MULTI_RESTAURANT_CART",
      );
    expect(
      (await add(user, { dish_id: "D0156", replace_cart: true })).items.map(
        (i) => i.dish_id,
      ),
    ).toEqual(["D0156"]);
  });

  it("placing an order retires the user's other previews: a stale id can't place a rebuilt identical cart", async () => {
    const user = await h.user();
    await add(user, { dish_id: "D0001" });
    const first = await h.commerce.preview(user);
    const second = await h.commerce.preview(user);
    await place(user, first.confirmation_id);
    await add(user, { dish_id: "D0001" }); // same cart as previewed by "second"
    await expectCode(place(user, second.confirmation_id), "CONFIRMATION_USED");
    expect(
      (await h.db.select().from(orders).where(eq(orders.userId, user.id))).length,
    ).toBe(1);
    expect((await h.commerce.viewCart(user)).items).toHaveLength(1);
  });

  it("a cart changed and changed back after preview → CART_CHANGED (bound to the cart version)", async () => {
    const user = await h.user();
    await add(user, { dish_id: "D0001" });
    const { confirmation_id } = await h.commerce.preview(user);
    await add(user, { dish_id: "D0001", quantity: 2, mode: "set" });
    await add(user, { dish_id: "D0001", quantity: 1, mode: "set" });
    await expectCode(place(user, confirmation_id), "CART_CHANGED");
    const fresh = await h.commerce.preview(user);
    expect((await place(user, fresh.confirmation_id)).status).toBe("PLACED");
  });

  it("a failed reconfirm keeps the other previews usable (the retirement only happens on success)", async () => {
    const user = await h.user({ budget: 500 });
    await add(user, { dish_id: "D0001", quantity: 2 });
    const a = await h.commerce.preview(user);
    const b = await h.commerce.preview(user);
    await expectCode(place(user, a.confirmation_id), "OVER_BUDGET_NEEDS_USER_CONFIRMATION");
    expect((await place(user, b.confirmation_id, true)).total).toBe(686);
    await expectCode(place(user, a.confirmation_id, true), "CONFIRMATION_USED");
  });

  it("a cart that became unsafe is refused at preview and at place", async () => {
    const user = await h.user();
    await add(user, { dish_id: "D0001" });
    const { confirmation_id } = await h.commerce.preview(user);
    const veg = {
      ...user,
      profile: { ...user.profile, diet: "jain" as const },
    };
    await expectCode(h.commerce.preview(veg), "DIET_CONFLICT");
    await expectCode(place(veg, confirmation_id), "DIET_CONFLICT");
  });

  it("two parallel place calls with the same id → exactly one order", async () => {
    const user = await h.user();
    await add(user, { dish_id: "D0001" });
    const { confirmation_id } = await h.commerce.preview(user);
    const results = await Promise.allSettled([
      place(user, confirmation_id),
      place(user, confirmation_id),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find(
      (r) => r.status === "rejected",
    ) as PromiseRejectedResult;
    expect(rejected.reason.code).toBe("CONFIRMATION_USED");
    expect(
      await h.db.select().from(orders).where(eq(orders.userId, user.id)),
    ).toHaveLength(1);
  });
});

describe("add_to_cart under concurrency (optimistic cart version)", () => {
  it("10 parallel adds of 1 → quantity 10, every response matches its own write", async () => {
    const user = await h.user();
    const views = await Promise.all(
      Array.from({ length: 10 }, () => add(user, { dish_id: "D0001" })),
    );
    expect((await h.commerce.viewCart(user)).items).toEqual([
      expect.objectContaining({ dish_id: "D0001", qty: 10 }),
    ]);
    // Each write happened at a distinct version, so the 10 views show 10 distinct quantities 1..10.
    expect(views.map((v) => v.items[0]!.qty).sort((a, b) => a - b)).toEqual(
      Array.from({ length: 10 }, (_, i) => i + 1),
    );
  });

  it("10 parallel adds of 3 → the cap of 20 holds; the rest fail with INVALID_QUANTITY", async () => {
    const user = await h.user();
    const results = await Promise.allSettled(
      Array.from({ length: 10 }, () => add(user, { dish_id: "D0001", quantity: 3 })),
    );
    const ok = results.filter((r) => r.status === "fulfilled");
    expect(ok).toHaveLength(6); // 6 × 3 = 18; a 7th would make 21
    for (const r of results)
      if (r.status === "rejected") expect(r.reason.code).toBe("INVALID_QUANTITY");
    expect((await h.commerce.viewCart(user)).items[0]!.qty).toBe(18);
  });

  it("a rejected dish never touches the cart (cheap checks first)", async () => {
    const user = await h.user({ diet: "veg" });
    await add(user, { dish_id: "D0001" });
    const before = await h.commerce.viewCart(user);
    await expectCode(add(user, { dish_id: "D0002" }), "DIET_CONFLICT");
    await expectCode(add(user, { dish_id: "D0301" }), "RESTAURANT_CLOSED");
    expect(await h.commerce.viewCart(user)).toEqual(before);
  });
});

describe("lifecycle, cancel and isolation", () => {
  async function placed(user: AuthUser) {
    await add(user, { dish_id: "D0001" });
    const { confirmation_id } = await h.commerce.preview(user);
    return place(user, confirmation_id);
  }

  it("the fake clock walks PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED", async () => {
    const user = await h.user();
    const order = await placed(user);
    const prep = 10; // D0001
    const steps: [number, string][] = [
      [0, "PLACED"],
      [1, "ACCEPTED"],
      [2, "PREPARING"],
      [prep, "OUT_FOR_DELIVERY"],
      [order.eta_minutes, "DELIVERED"],
    ];
    for (const [min, status] of steps) {
      h.setNow(new Date(START.getTime() + min * 60_000));
      const track = await h.commerce.track(user);
      expect([min, track.status]).toEqual([min, status]);
      expect(track.eta_remaining_minutes).toBe(
        Math.max(0, order.eta_minutes - min),
      );
    }
    const track = await h.commerce.track(user, order.order_id);
    expect(
      track.timeline.map((s) => [
        s.status,
        (new Date(s.at).getTime() - START.getTime()) / 60_000,
      ]),
    ).toEqual(steps.map(([m, s]) => [s, m]));
    expect(track.timeline.every((s) => s.done)).toBe(true);
  });

  it("cancel before OUT_FOR_DELIVERY works and is idempotent; after → CANNOT_CANCEL", async () => {
    const user = await h.user();
    const first = await placed(user);
    h.advanceMinutes(1.5);
    expect(await h.commerce.cancel(user, first.order_id)).toEqual({
      order_id: first.order_id,
      status: "CANCELLED",
    });
    expect(await h.commerce.cancel(user, first.order_id)).toEqual({
      order_id: first.order_id,
      status: "CANCELLED",
    });
    expect((await h.commerce.track(user, first.order_id)).status).toBe(
      "CANCELLED",
    );

    h.setNow(new Date(START));
    const second = await placed(user);
    h.advanceMinutes(10);
    await expectCode(h.commerce.cancel(user, second.order_id), "CANNOT_CANCEL");
  });

  it("track/cancel with no or unknown orders → ORDER_NOT_FOUND", async () => {
    const user = await h.user();
    await expectCode(h.commerce.track(user), "ORDER_NOT_FOUND");
    await expectCode(h.commerce.track(user, "nope"), "ORDER_NOT_FOUND");
    await expectCode(
      h.commerce.cancel(user, "00000000-0000-4000-8000-000000000000"),
      "ORDER_NOT_FOUND",
    );
  });

  it("user A can't see, track, cancel or place with user B's cart, orders or confirmations", async () => {
    const a = await h.user();
    const b = await h.user();
    const order = await placed(b);
    await add(b, { dish_id: "D0005" });
    const { confirmation_id } = await h.commerce.preview(b);

    expect((await h.commerce.viewCart(a)).items).toHaveLength(0);
    expect(await h.commerce.listOrders(a)).toEqual({ orders: [] });
    await expectCode(h.commerce.track(a, order.order_id), "ORDER_NOT_FOUND");
    await expectCode(h.commerce.cancel(a, order.order_id), "ORDER_NOT_FOUND");
    await add(a, { dish_id: "D0005" });
    await expectCode(place(a, confirmation_id), "CONFIRMATION_INVALID");

    // B's confirmation and order are untouched.
    expect((await place(b, confirmation_id)).total).toBe(286);
    expect((await h.commerce.track(b, order.order_id)).status).toBe("PLACED");
  });
});
