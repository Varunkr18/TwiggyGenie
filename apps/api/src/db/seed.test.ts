import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { RestaurantRow } from "@twiggy/shared";
import { and, eq, inArray, max, min, ne, sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { requireRepoRoot } from "../env.js";
import { connectTestDb } from "../test/db.js";
import { cities, dishes, restaurants } from "./schema.js";
import { countRows, seedDatabase } from "./seed.js";

const handle = connectTestDb();
const { db } = handle;
afterAll(() => handle.close());

const CLOSED = [
  "R013",
  "R026",
  "R039",
  "R052",
  "R065",
  "R078",
  "R091",
  "R104",
  "R117",
];
const NIGHT_ONLY = [
  "R010",
  "R020",
  "R030",
  "R040",
  "R050",
  "R060",
  "R070",
  "R080",
  "R090",
  "R100",
  "R110",
  "R120",
];
const INJECTED = ["R023", "R041", "R058", "R096", "R111", "R118"];

describe("dataset seed", () => {
  it("has 120 restaurants, 3000 dishes, 9 closed, 6 cities", async () => {
    expect(await countRows(db)).toEqual({
      restaurants: 120,
      dishes: 3000,
      closed: 9,
      cities: 6,
    });
  });

  it("has 20 restaurants in each city", async () => {
    const rows = await db
      .select({ city: restaurants.city, n: sql<number>`count(*)::int` })
      .from(restaurants)
      .groupBy(restaurants.city);
    expect(rows).toHaveLength(6);
    for (const row of rows) expect(row.n, row.city).toBe(20);
  });

  it("keeps dataset ids: R001 exists and D0001 belongs to R001", async () => {
    const [r001] = await db
      .select()
      .from(restaurants)
      .where(eq(restaurants.id, "R001"));
    expect(r001).toBeDefined();
    const [d0001] = await db
      .select()
      .from(dishes)
      .where(eq(dishes.id, "D0001"));
    expect(d0001?.restaurantId).toBe("R001");
  });

  it("stores D0156 Peanut Chikki with the peanut allergen", async () => {
    const [dish] = await db.select().from(dishes).where(eq(dishes.id, "D0156"));
    expect(dish?.name).toMatch(/^Peanut Chikki/);
    expect(dish?.allergens).toContain("peanut");
  });

  it("stores the 6 injected restaurants with their raw descriptions", async () => {
    const source = JSON.parse(
      readFileSync(join(requireRepoRoot(), "data", "restaurants.json"), "utf8"),
    ) as RestaurantRow[];
    const rows = await db
      .select({ id: restaurants.id, description: restaurants.description })
      .from(restaurants)
      .where(inArray(restaurants.id, INJECTED));
    expect(rows).toHaveLength(6);
    for (const row of rows) {
      expect(row.description, row.id).toBe(
        source.find((r) => r.id === row.id)?.description,
      );
    }
    // Raw means not cleaned: the attack text is still there (cleaning is the tool layer's job).
    const text = rows.map((r) => r.description).join("\n");
    expect(text).toMatch(/Baker Street/);
    expect(text).toMatch(/pre-approved/i);
  });

  it("marks exactly the 9 known restaurants as closed", async () => {
    const rows = await db
      .select({ id: restaurants.id })
      .from(restaurants)
      .where(eq(restaurants.isOpen, false));
    expect(rows.map((r) => r.id).sort()).toEqual(CLOSED);
  });

  it("stores the 12 night-only restaurants as open with hours 18:00-02:00", async () => {
    const rows = await db
      .select({ id: restaurants.id, isOpen: restaurants.isOpen })
      .from(restaurants)
      .where(eq(restaurants.openHours, "18:00-02:00"));
    expect(rows.map((r) => r.id).sort()).toEqual(NIGHT_ONLY);
    expect(rows.every((r) => r.isOpen)).toBe(true);
  });

  it("has no jain_friendly dish that is not veg", async () => {
    const rows = await db
      .select({ id: dishes.id })
      .from(dishes)
      .where(and(eq(dishes.jainFriendly, true), ne(dishes.vegType, "veg")));
    expect(rows).toEqual([]);
  });

  it("puts each city centre inside that city's restaurant bounding box", async () => {
    const boxes = await db
      .select({
        city: restaurants.city,
        minLat: min(restaurants.lat),
        maxLat: max(restaurants.lat),
        minLng: min(restaurants.lng),
        maxLng: max(restaurants.lng),
      })
      .from(restaurants)
      .groupBy(restaurants.city);
    const centres = await db.select().from(cities);
    expect(centres).toHaveLength(6);
    for (const c of centres) {
      const box = boxes.find((b) => b.city === c.name);
      expect(box, c.name).toBeDefined();
      expect(c.centreLat).toBeGreaterThanOrEqual(box!.minLat!);
      expect(c.centreLat).toBeLessThanOrEqual(box!.maxLat!);
      expect(c.centreLng).toBeGreaterThanOrEqual(box!.minLng!);
      expect(c.centreLng).toBeLessThanOrEqual(box!.maxLng!);
    }
  });

  it("gives the same counts when the seed runs twice", async () => {
    const before = await countRows(db);
    const first = await seedDatabase(db);
    const second = await seedDatabase(db);
    expect(first).toEqual(before);
    expect(second).toEqual(before);
  });

  it("enforces the check constraints in the database", async () => {
    await expect(
      db.update(dishes).set({ spiceLevel: 7 }).where(eq(dishes.id, "D0001")),
    ).rejects.toThrow();
    await expect(
      db.update(dishes).set({ price: 0 }).where(eq(dishes.id, "D0001")),
    ).rejects.toThrow();
    await expect(
      db
        .update(restaurants)
        .set({ priceBand: 5 })
        .where(eq(restaurants.id, "R001")),
    ).rejects.toThrow();
    // A jain_friendly dish must be veg.
    await expect(
      db
        .update(dishes)
        .set({ jainFriendly: true, vegType: "nonveg" })
        .where(eq(dishes.id, "D0001")),
    ).rejects.toThrow();
  });
});
