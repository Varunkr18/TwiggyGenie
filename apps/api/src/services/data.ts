// Loading rows and mapping them to guardrail shapes. Cart queries are always filtered by user id.
import { and, eq, inArray, sql } from "drizzle-orm";
import type { AuthUser } from "../users/service.js";
import type { Db } from "../db/index.js";
import { cartItems, carts, dishes, restaurants } from "../db/schema.js";
import type {
  GuardDish,
  GuardProfile,
  GuardRestaurant,
} from "../guardrails/index.js";

export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
export type Conn = Db | Tx;

export type RestaurantRow = typeof restaurants.$inferSelect;
export type DishRow = typeof dishes.$inferSelect;

export const toGuardRestaurant = (r: RestaurantRow): GuardRestaurant => ({
  id: r.id,
  name: r.name,
  city: r.city,
  isOpen: r.isOpen,
  lat: r.lat,
  lng: r.lng,
});

export const toGuardDish = (d: DishRow): GuardDish => ({
  id: d.id,
  restaurantId: d.restaurantId,
  name: d.name,
  vegType: d.vegType,
  jainFriendly: d.jainFriendly,
  allergens: d.allergens,
  price: d.price,
  prepMinutes: d.prepMinutes,
});

export const toGuardProfile = (user: AuthUser): GuardProfile => ({
  city: user.profile.city,
  diet: user.profile.diet,
  allergens: user.profile.allergens,
  budget: user.profile.budget,
  lat: user.profile.lat,
  lng: user.profile.lng,
});

/** user_context for search, menu and cart outputs. */
export const userContext = (user: AuthUser) => ({
  city: user.profile.city,
  diet: user.profile.diet,
  allergens: user.profile.allergens,
  budget: user.profile.budget,
});

export async function findRestaurant(
  db: Conn,
  id: string,
): Promise<RestaurantRow | null> {
  const [row] = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.id, id))
    .limit(1);
  return row ?? null;
}

export async function findDish(db: Conn, id: string): Promise<DishRow | null> {
  const [row] = await db
    .select()
    .from(dishes)
    .where(eq(dishes.id, id))
    .limit(1);
  return row ?? null;
}

/** A dish and its restaurant in one query. */
export async function findDishWithRestaurant(
  db: Conn,
  id: string,
): Promise<{ dish: DishRow; restaurant: RestaurantRow } | null> {
  const [row] = await db
    .select({ dish: dishes, restaurant: restaurants })
    .from(dishes)
    .innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId))
    .where(eq(dishes.id, id))
    .limit(1);
  return row ?? null;
}

export async function cityRestaurants(
  db: Conn,
  city: string,
): Promise<RestaurantRow[]> {
  return db
    .select()
    .from(restaurants)
    .where(eq(restaurants.city, city))
    .orderBy(restaurants.id);
}

/** Groups (restaurant, dish) join rows by restaurant, keeping the row order. */
function groupMenus(
  rows: { restaurant: RestaurantRow; dish: DishRow | null }[],
): { restaurant: RestaurantRow; dishes: DishRow[] }[] {
  const out = new Map<string, { restaurant: RestaurantRow; dishes: DishRow[] }>();
  for (const { restaurant, dish } of rows) {
    let entry = out.get(restaurant.id);
    if (!entry) out.set(restaurant.id, (entry = { restaurant, dishes: [] }));
    if (dish) entry.dishes.push(dish);
  }
  return [...out.values()];
}

/**
 * Every restaurant of a city with its dishes: two queries run in parallel (one round trip). A single join would
 * repeat every restaurant column for each of its 25 dishes.
 */
export async function cityMenus(db: Conn, city: string) {
  const [rs, ds] = await Promise.all([
    cityRestaurants(db, city),
    db
      .select({ dish: dishes })
      .from(dishes)
      .innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId))
      .where(eq(restaurants.city, city))
      .orderBy(dishes.id),
  ]);
  const byRestaurant = new Map<string, DishRow[]>();
  for (const { dish } of ds)
    byRestaurant.set(dish.restaurantId, [...(byRestaurant.get(dish.restaurantId) ?? []), dish]);
  return rs.map((restaurant) => ({ restaurant, dishes: byRestaurant.get(restaurant.id) ?? [] }));
}

/** One restaurant with its dishes, in one query; null if the id is unknown. */
export async function restaurantMenu(db: Conn, id: string) {
  const rows = await db
    .select({ restaurant: restaurants, dish: dishes })
    .from(restaurants)
    .leftJoin(dishes, eq(dishes.restaurantId, restaurants.id))
    .where(eq(restaurants.id, id))
    .orderBy(dishes.id);
  return groupMenus(rows)[0] ?? null;
}

export async function dishesOf(
  db: Conn,
  restaurantIds: string[],
): Promise<DishRow[]> {
  if (restaurantIds.length === 0) return [];
  return db
    .select()
    .from(dishes)
    .where(inArray(dishes.restaurantId, restaurantIds))
    .orderBy(dishes.id);
}

export interface LoadedCart {
  cartId: string | null;
  /** carts.version: +1 on every write (0 when there is no cart row yet). */
  version: number;
  restaurant: RestaurantRow | null;
  lines: { dish: DishRow; qty: number }[];
}

/** The user's cart with its restaurant and dishes, in ONE query filtered by the user id. */
export async function loadCart(db: Conn, userId: string): Promise<LoadedCart> {
  const rows = await db
    .select({
      cartId: carts.id,
      version: carts.version,
      restaurant: restaurants,
      dish: dishes,
      qty: cartItems.qty,
    })
    .from(carts)
    .leftJoin(restaurants, eq(restaurants.id, carts.restaurantId))
    .leftJoin(cartItems, eq(cartItems.cartId, carts.id))
    .leftJoin(dishes, eq(dishes.id, cartItems.dishId))
    .where(eq(carts.userId, userId))
    .orderBy(dishes.id);
  const first = rows[0];
  if (!first) return { cartId: null, version: 0, restaurant: null, lines: [] };
  return {
    cartId: first.cartId,
    version: first.version,
    restaurant: first.restaurant,
    lines: rows.flatMap((r) =>
      r.dish && r.qty !== null ? [{ dish: r.dish, qty: r.qty }] : [],
    ),
  };
}

/**
 * Writes the whole cart in ONE statement, only if carts.version is still `expectedVersion` (optimistic
 * concurrency: no row lock, no transaction). Creates the cart row when there is none (expected version 0).
 * Returns false when another write got there first; the caller re-reads and retries.
 */
export async function writeCartIfVersion(
  db: Conn,
  userId: string,
  expectedVersion: number,
  restaurantId: string | null,
  lines: { dishId: string; qty: number }[],
  now: Date,
): Promise<boolean> {
  const json = JSON.stringify(lines.map((l) => ({ dish_id: l.dishId, qty: l.qty })));
  const result = await db.execute(sql`
    WITH lines AS (
      SELECT x.dish_id, x.qty FROM jsonb_to_recordset(${json}::jsonb) AS x(dish_id text, qty integer)
    ), c AS (
      INSERT INTO carts (user_id, restaurant_id, version, updated_at)
      VALUES (${userId}, ${restaurantId}, ${expectedVersion + 1}, ${now})
      ON CONFLICT (user_id) DO UPDATE
        SET restaurant_id = EXCLUDED.restaurant_id, version = carts.version + 1, updated_at = EXCLUDED.updated_at
        WHERE carts.version = ${expectedVersion}
      RETURNING id
    ), removed AS (
      DELETE FROM cart_items
      WHERE cart_id IN (SELECT id FROM c) AND dish_id NOT IN (SELECT dish_id FROM lines)
    ), upserted AS (
      INSERT INTO cart_items (cart_id, dish_id, qty)
      SELECT c.id, lines.dish_id, lines.qty FROM c CROSS JOIN lines
      ON CONFLICT (cart_id, dish_id) DO UPDATE SET qty = EXCLUDED.qty
    )
    SELECT id FROM c`);
  return result.rows.length === 1;
}

/** The user's cart id, creating the row if needed, locked for this transaction. */
export async function lockCartRow(
  tx: Tx,
  userId: string,
  now: Date,
): Promise<string> {
  await tx
    .insert(carts)
    .values({ userId, updatedAt: now })
    .onConflictDoNothing({ target: carts.userId });
  const [row] = await tx
    .select({ id: carts.id })
    .from(carts)
    .where(eq(carts.userId, userId))
    .for("update");
  if (!row) throw new Error("cart row missing after insert");
  return row.id;
}

/** Replaces the user's cart contents and bumps carts.version (so older confirmations stop matching). */
export async function writeCart(
  tx: Tx,
  userId: string,
  cartId: string,
  restaurantId: string | null,
  lines: { dishId: string; qty: number }[],
  now: Date,
): Promise<void> {
  await tx
    .update(carts)
    .set({ restaurantId, updatedAt: now, version: sql`${carts.version} + 1` })
    .where(and(eq(carts.id, cartId), eq(carts.userId, userId)));
  await tx.delete(cartItems).where(eq(cartItems.cartId, cartId));
  if (lines.length > 0)
    await tx
      .insert(cartItems)
      .values(lines.map((l) => ({ cartId, dishId: l.dishId, qty: l.qty })));
}
