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

/** The user's cart with its dishes. `lock` takes a row lock on the cart (inside a transaction). */
export async function loadCart(
  db: Conn,
  userId: string,
  lock = false,
): Promise<LoadedCart> {
  const query = db
    .select({
      id: carts.id,
      restaurantId: carts.restaurantId,
      version: carts.version,
    })
    .from(carts)
    .where(eq(carts.userId, userId))
    .limit(1);
  const [cart] = lock ? await query.for("update") : await query;
  if (!cart) return { cartId: null, version: 0, restaurant: null, lines: [] };
  const rows = await db
    .select({ dish: dishes, qty: cartItems.qty })
    .from(cartItems)
    .innerJoin(carts, eq(carts.id, cartItems.cartId))
    .innerJoin(dishes, eq(dishes.id, cartItems.dishId))
    .where(and(eq(cartItems.cartId, cart.id), eq(carts.userId, userId)))
    .orderBy(dishes.id);
  const restaurant = cart.restaurantId
    ? await findRestaurant(db, cart.restaurantId)
    : null;
  return { cartId: cart.id, version: cart.version, restaurant, lines: rows };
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
