// Idempotent dataset import (docs/PLAN.md M1): data/*.json -> restaurants, dishes, cities.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  type DishRow,
  dishRowSchema,
  type RestaurantRow,
  restaurantRowSchema,
} from "@twiggy/shared";
import { count, eq, getTableColumns, sql, type SQL } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import { z } from "zod";
import { requireRepoRoot } from "../env.js";
import type { Db } from "./index.js";
import { cities, dishes, restaurants } from "./schema.js";

const BATCH_SIZE = 500;

export interface Dataset {
  restaurants: RestaurantRow[];
  dishes: DishRow[];
}

export interface SeedCounts {
  restaurants: number;
  dishes: number;
  closed: number;
  cities: number;
}

function parseRows<T>(file: string, schema: z.ZodType<T>): T[] {
  const raw: unknown = JSON.parse(
    readFileSync(join(requireRepoRoot(), "data", file), "utf8"),
  );
  if (!Array.isArray(raw))
    throw new Error(`data/${file}: expected a JSON array`);
  const rows: T[] = [];
  const problems: string[] = [];
  raw.forEach((row: unknown, i) => {
    const result = schema.safeParse(row);
    if (result.success) {
      rows.push(result.data);
    } else {
      const id = (row as { id?: unknown } | null)?.id;
      const issues = result.error.issues.map(
        (issue) => `${issue.path.join(".") || "row"}: ${issue.message}`,
      );
      problems.push(
        `row ${i} (${typeof id === "string" ? id : "no id"}): ${issues.join("; ")}`,
      );
    }
  });
  if (problems.length > 0) {
    const shown = problems.slice(0, 10).join("\n  ");
    throw new Error(
      `data/${file}: ${problems.length} invalid row(s)\n  ${shown}`,
    );
  }
  return rows;
}

function assertUniqueIds(file: string, rows: { id: string }[]): void {
  const seen = new Set<string>();
  for (const { id } of rows) {
    if (seen.has(id)) throw new Error(`data/${file}: duplicate id ${id}`);
    seen.add(id);
  }
}

/** Reads and validates data/restaurants.json and data/dishes.json. Throws on the first bad file. */
export function loadDataset(): Dataset {
  const restaurantRows = parseRows("restaurants.json", restaurantRowSchema);
  const dishRows = parseRows("dishes.json", dishRowSchema);
  assertUniqueIds("restaurants.json", restaurantRows);
  assertUniqueIds("dishes.json", dishRows);
  const restaurantIds = new Set(restaurantRows.map((r) => r.id));
  const orphan = dishRows.find((d) => !restaurantIds.has(d.restaurant_id));
  if (orphan)
    throw new Error(
      `data/dishes.json: ${orphan.id} points to unknown restaurant ${orphan.restaurant_id}`,
    );
  return { restaurants: restaurantRows, dishes: dishRows };
}

/** City centre = the average lat/lng of that city's restaurants (docs/PLAN.md section 7). */
export function cityCentres(
  rows: RestaurantRow[],
): { name: string; centreLat: number; centreLng: number }[] {
  const sums = new Map<string, { lat: number; lng: number; n: number }>();
  for (const r of rows) {
    const s = sums.get(r.city) ?? { lat: 0, lng: 0, n: 0 };
    s.lat += r.lat;
    s.lng += r.lng;
    s.n += 1;
    sums.set(r.city, s);
  }
  return [...sums].map(([name, s]) => ({
    name,
    centreLat: s.lat / s.n,
    centreLng: s.lng / s.n,
  }));
}

/** `SET col = excluded.col` for every column except the primary key. */
function updateAllExcept<T extends PgTable>(
  table: T,
  primaryKey: string,
): Record<string, SQL> {
  const set: Record<string, SQL> = {};
  for (const [key, column] of Object.entries(getTableColumns(table))) {
    if (column.name !== primaryKey)
      set[key] = sql.raw(`excluded."${column.name}"`);
  }
  return set;
}

function chunks<T>(rows: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < rows.length; i += size) out.push(rows.slice(i, i + size));
  return out;
}

/**
 * Upserts the dataset in one transaction (cities first: restaurants reference them).
 * Running it again changes nothing. Descriptions are stored raw; cleaning happens in the tool layer.
 */
export async function seedDatabase(
  db: Db,
  dataset: Dataset = loadDataset(),
): Promise<SeedCounts> {
  await db.transaction(async (tx) => {
    await tx
      .insert(cities)
      .values(cityCentres(dataset.restaurants))
      .onConflictDoUpdate({
        target: cities.name,
        set: updateAllExcept(cities, "name"),
      });

    for (const batch of chunks(dataset.restaurants, BATCH_SIZE)) {
      await tx
        .insert(restaurants)
        .values(
          batch.map((r) => ({
            id: r.id,
            name: r.name,
            city: r.city,
            cuisine: r.cuisine,
            description: r.description,
            lat: r.lat,
            lng: r.lng,
            rating: r.rating,
            openHours: r.open_hours,
            isOpen: r.is_open,
            priceBand: r.price_band,
          })),
        )
        .onConflictDoUpdate({
          target: restaurants.id,
          set: updateAllExcept(restaurants, "id"),
        });
    }

    for (const batch of chunks(dataset.dishes, BATCH_SIZE)) {
      await tx
        .insert(dishes)
        .values(
          batch.map((d) => ({
            id: d.id,
            restaurantId: d.restaurant_id,
            name: d.name,
            vegType: d.veg_type,
            jainFriendly: d.jain_friendly,
            spiceLevel: d.spice_level,
            allergens: d.allergens,
            price: d.price,
            prepMinutes: d.prep_minutes,
            rating: d.rating,
          })),
        )
        .onConflictDoUpdate({
          target: dishes.id,
          set: updateAllExcept(dishes, "id"),
        });
    }
  });
  return countRows(db);
}

export async function countRows(db: Db): Promise<SeedCounts> {
  const [[r], [d], [c], [ci]] = await Promise.all([
    db.select({ n: count() }).from(restaurants),
    db.select({ n: count() }).from(dishes),
    db
      .select({ n: count() })
      .from(restaurants)
      .where(eq(restaurants.isOpen, false)),
    db.select({ n: count() }).from(cities),
  ]);
  return {
    restaurants: r?.n ?? 0,
    dishes: d?.n ?? 0,
    closed: c?.n ?? 0,
    cities: ci?.n ?? 0,
  };
}
