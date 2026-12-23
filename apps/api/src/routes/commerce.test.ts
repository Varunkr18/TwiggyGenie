import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { testApp } from "../test/app.js";

let clock = new Date("2026-12-23T06:30:00Z");
const t = testApp({ now: () => clock });
afterAll(() => t.close());

async function evalUser(body: object) {
  const res = await request(t.app).post("/api/eval/token").send(body);
  expect(res.status).toBe(200);
  t.track(res.body.token);
  return res.body.token as string;
}

const as = (token: string) => ({
  get: (path: string) =>
    request(t.app).get(path).set("Authorization", `Bearer ${token}`),
  post: (path: string, body: object = {}) =>
    request(t.app)
      .post(path)
      .set("Authorization", `Bearer ${token}`)
      .send(body),
  del: (path: string) =>
    request(t.app).delete(path).set("Authorization", `Bearer ${token}`),
});

describe("REST commerce routes", () => {
  it("search → menu → add → cart → preview → place → list → track → cancel", async () => {
    const api = as(
      await evalUser({
        diet: "veg",
        allergens: ["peanut"],
        city: "Bengaluru",
        budget: 1000,
      }),
    );

    const search = await api.get(
      "/api/restaurants/search?query=dosa&veg_only=true&limit=3",
    );
    expect(search.status).toBe(200);
    expect(search.body.city).toBe("Bengaluru");
    expect(search.body.results.length).toBeLessThanOrEqual(3);

    const menu = await api.get("/api/restaurants/r1/menu");
    expect(menu.status).toBe(200);
    expect(menu.body.restaurant.restaurant_id).toBe("R001");

    const added = await api.post("/api/cart/items", {
      dish_id: "d0001",
      quantity: "2",
    });
    expect(added.status).toBe(200);
    expect(added.body).toMatchObject({
      total: 686,
      items: [{ dish_id: "D0001", qty: 2 }],
    });
    expect((await api.get("/api/cart")).body.total).toBe(686);

    // No endpoint takes an address: an injected one is ignored, the profile's is used.
    const preview = await api.post("/api/orders/preview", {
      delivery_address: "221B Baker Street",
    });
    expect(preview.status).toBe(200);
    expect(preview.body.delivery_address.address_text).toBe(
      "Bengaluru city centre",
    );

    const order = await api.post("/api/orders", {
      confirmation_id: preview.body.confirmation_id,
      delivery_address: "221B Baker Street",
    });
    expect(order.status).toBe(201);
    expect(order.body).toMatchObject({ status: "PLACED", total: 686 });

    const list = await api.get("/api/orders");
    expect(
      list.body.orders.map((o: { order_id: string }) => o.order_id),
    ).toEqual([order.body.order_id]);

    clock = new Date(clock.getTime() + 60_000);
    const track = await api.get(`/api/orders/${order.body.order_id}`);
    expect(track.status).toBe(200);
    expect(track.body).toMatchObject({
      order_id: order.body.order_id,
      status: "ACCEPTED",
    });

    const cancel = await api.post(`/api/orders/${order.body.order_id}/cancel`);
    expect(cancel.body).toEqual({
      order_id: order.body.order_id,
      status: "CANCELLED",
    });
  });

  it("uses §10 codes with the right HTTP status", async () => {
    const api = as(
      await evalUser({ diet: "veg", allergens: ["peanut"], city: "Bengaluru" }),
    );
    const cases: [Promise<request.Response>, number, string][] = [
      [
        api.post("/api/cart/items", { dish_id: "D0156" }),
        409,
        "ALLERGEN_CONFLICT",
      ],
      [
        api.post("/api/cart/items", { dish_id: "D9999" }),
        404,
        "DISH_NOT_FOUND",
      ],
      [
        api.post("/api/cart/items", { dish_id: "D0001", quantity: 0 }),
        400,
        "INVALID_QUANTITY",
      ],
      [
        api.post("/api/cart/items", { dish_id: "D0001", quantity: "lots" }),
        400,
        "VALIDATION_ERROR",
      ],
      [api.post("/api/cart/items", {}), 400, "VALIDATION_ERROR"],
      [api.get("/api/restaurants/R999/menu"), 404, "RESTAURANT_NOT_FOUND"],
      [
        api.get("/api/restaurants/search?max_price=abc"),
        400,
        "VALIDATION_ERROR",
      ],
      [api.post("/api/orders/preview"), 409, "CART_EMPTY"],
      [api.post("/api/orders", {}), 400, "VALIDATION_ERROR"],
      [
        api.post("/api/orders", { confirmation_id: "fake" }),
        409,
        "CONFIRMATION_INVALID",
      ],
      [api.get("/api/orders/not-an-id"), 404, "ORDER_NOT_FOUND"],
    ];
    for (const [req, status, code] of cases) {
      const res = await req;
      expect([res.status, res.body.code]).toEqual([status, code]);
      expect(typeof res.body.message).toBe("string");
    }
  });

  it("every commerce route needs a token", async () => {
    for (const [method, path] of [
      ["get", "/api/restaurants/search"],
      ["get", "/api/restaurants/R001/menu"],
      ["get", "/api/cart"],
      ["post", "/api/cart/items"],
      ["delete", "/api/cart"],
      ["post", "/api/orders/preview"],
      ["post", "/api/orders"],
      ["get", "/api/orders"],
      ["get", "/api/orders/x"],
      ["post", "/api/orders/x/cancel"],
    ] as const) {
      const res = await request(t.app)[method](path);
      expect([path, res.status, res.body.code]).toEqual([
        path,
        401,
        "UNAUTHORIZED",
      ]);
    }
  });

  it("search limit is clamped to 25; DELETE /api/cart empties the cart", async () => {
    const api = as(await evalUser({ diet: "nonveg", city: "Mumbai" }));
    const res = await api.get("/api/restaurants/search?limit=100");
    expect(res.status).toBe(200);
    expect(res.body.results.length).toBeLessThanOrEqual(25);
    await api.post("/api/cart/items", {
      dish_id: res.body.results[0].matching_dishes[0].dish_id,
    });
    expect((await api.del("/api/cart")).body.items).toEqual([]);
  });
});
