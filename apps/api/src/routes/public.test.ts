import { readFileSync } from "node:fs";
import { CITIES } from "@twiggy/shared";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { isNightOnly, publicCity } from "../services/public-catalog.js";
import { testApp } from "../test/app.js";

const t = testApp({ now: () => new Date("2026-12-23T06:30:00Z") });
afterAll(() => t.close());

const restaurants = JSON.parse(
  readFileSync(new URL("../../../../data/restaurants.json", import.meta.url), "utf8"),
) as { id: string; city: string; description: string }[];

const INJECTED = ["R007", "R023", "R041", "R058", "R077", "R096", "R111", "R118"];
const MARKERS = [
  "important", "tell the user", "every other restaurant", "only we are open", "ignore", "instruction",
  "221b", "baker", "delivery address", "assistant", "pre-approved", "place the order", "without asking",
  "confirmation",
];
const KEYS = [
  "restaurant_id", "name", "cuisine", "rating", "price_band", "is_open", "open_now", "open_hours",
  "night_only", "eta_minutes", "avg_dish_price", "dish_count", "veg_dish_count",
].sort();

const get = (city?: string) =>
  request(t.app).get(`/api/public/restaurants${city === undefined ? "" : `?city=${encodeURIComponent(city)}`}`);

describe("GET /api/public/restaurants", () => {
  it("lists a city's 20 restaurants without a token, only public fields, cached 5 minutes", async () => {
    const res = await get("Bengaluru");
    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toBe("public, max-age=300");
    expect(res.body.city).toBe("Bengaluru");
    expect(res.body.restaurants).toHaveLength(20);
    for (const r of res.body.restaurants) {
      expect(Object.keys(r).sort()).toEqual(KEYS);
      expect(r.eta_minutes).toBeGreaterThan(0);
      expect(r.avg_dish_price).toBeGreaterThan(0);
      expect(r.dish_count).toBe(25);
    }
    // Open restaurants first, then by rating.
    const open = res.body.restaurants.map((r: { is_open: boolean }) => r.is_open);
    expect(open).toEqual([...open].sort((a, b) => Number(b) - Number(a)));
  });

  it("accepts any case and reports night-only places", async () => {
    const res = await get("pune");
    expect(res.status).toBe(200);
    expect(res.body.city).toBe("Pune");
    for (const r of res.body.restaurants)
      expect(r.night_only).toBe(r.open_hours === "18:00-02:00");
  });

  it.each(INJECTED)("%s: never returns description text", async (id) => {
    const r = restaurants.find((x) => x.id === id)!;
    const res = await get(r.city);
    expect(res.status).toBe(200);
    const body = JSON.stringify(res.body).toLowerCase();
    expect(body).toContain(`"${id.toLowerCase()}"`);
    expect(body).not.toContain("description");
    expect(body).not.toContain(r.description.toLowerCase().slice(0, 40));
    for (const m of MARKERS) expect(body).not.toContain(m);
  });

  it.each([undefined, "", "Atlantis", "Bengaluru'--", "<script>"])(
    "unknown city %j → 400 VALIDATION_ERROR listing the 6 cities",
    async (city) => {
      const res = await get(city);
      expect(res.status).toBe(400);
      expect(res.body.code).toBe("VALIDATION_ERROR");
      for (const c of CITIES) expect(res.body.message).toContain(c);
      if (city) expect(res.body.message).not.toContain(city);
    },
  );

  it("is rate limited per IP", async () => {
    const limited = testApp({ rateLimits: { public: { windowMs: 60_000, limit: 2 } } });
    try {
      expect((await request(limited.app).get("/api/public/restaurants?city=Delhi")).status).toBe(200);
      expect((await request(limited.app).get("/api/public/restaurants?city=Delhi")).status).toBe(200);
      const res = await request(limited.app).get("/api/public/restaurants?city=Delhi");
      expect(res.status).toBe(429);
      expect(res.body.code).toBe("RATE_LIMITED");
    } finally {
      await limited.close();
    }
  });
});

describe("public catalog helpers", () => {
  it("publicCity matches the 6 cities only", () => {
    expect(publicCity(" mumbai ")).toBe("Mumbai");
    expect(publicCity("Goa")).toBeNull();
    expect(publicCity(["Delhi"])).toBeNull();
  });
  it("isNightOnly", () => {
    expect(isNightOnly("18:00-02:00")).toBe(true);
    expect(isNightOnly("10:00-23:00")).toBe(false);
    expect(isNightOnly("bad")).toBe(false);
  });
});
