// "Your usual" (G2, docs/PLAN.md section 12): the user's most frequent restaurant and their most frequent dish there.
// Only a suggestion for the chat start; nothing is added to the cart. Every query is filtered by the user id.
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { orderItems, orders } from "../db/schema.js";
import { dishViolation, restaurantViolation } from "../guardrails/index.js";
import type { AuthUser } from "../users/service.js";
import type { CommerceDeps } from "./context.js";
import {
  findDishWithRestaurant,
  toGuardDish,
  toGuardProfile,
  toGuardRestaurant,
} from "./data.js";

export interface Usual {
  restaurant: { restaurant_id: string; name: string };
  dish: { dish_id: string; name: string; price: number };
  /** Past orders that had this dish. */
  times_ordered: number;
}

/** At least this many past (not cancelled) orders before a usual is offered. */
export const MIN_ORDERS_FOR_USUAL = 2;
/** Only the most recent orders count. */
const RECENT_ORDERS = 50;

interface Tally {
  count: number;
  last: number;
}

function bump(map: Map<string, Tally>, key: string, at: number): void {
  const t = map.get(key) ?? { count: 0, last: 0 };
  map.set(key, { count: t.count + 1, last: Math.max(t.last, at) });
}

/** Keys from most to least frequent; ties go to the most recent. */
const ranked = (map: Map<string, Tally>) =>
  [...map.entries()]
    .sort(([, a], [, b]) => b.count - a.count || b.last - a.last)
    .map(([key]) => key);

/**
 * The usual, or null when the user has fewer than 2 past orders or no dish from their usual restaurant is still
 * safe and orderable for the current profile (diet, allergens, city, open).
 */
export async function findUsual(
  deps: CommerceDeps,
  user: AuthUser,
): Promise<Usual | null> {
  const db = deps.getDb();
  const recent = await db
    .select({ id: orders.id, restaurantId: orders.restaurantId, placedAt: orders.placedAt })
    .from(orders)
    .where(and(eq(orders.userId, user.id), isNull(orders.cancelledAt)))
    .orderBy(desc(orders.placedAt))
    .limit(RECENT_ORDERS);
  if (recent.length < MIN_ORDERS_FOR_USUAL) return null;

  const byRestaurant = new Map<string, Tally>();
  for (const o of recent) bump(byRestaurant, o.restaurantId, o.placedAt.getTime());
  const restaurantId = ranked(byRestaurant)[0]!;
  const theirs = recent.filter((o) => o.restaurantId === restaurantId);
  const placed = new Map(theirs.map((o) => [o.id, o.placedAt.getTime()]));

  const items = await db
    .select({ orderId: orderItems.orderId, dishId: orderItems.dishId })
    .from(orderItems)
    .innerJoin(orders, eq(orders.id, orderItems.orderId))
    .where(and(eq(orders.userId, user.id), inArray(orderItems.orderId, [...placed.keys()])));
  const byDish = new Map<string, Tally>();
  for (const i of items) bump(byDish, i.dishId, placed.get(i.orderId) ?? 0);

  const profile = toGuardProfile(user);
  for (const dishId of ranked(byDish)) {
    const found = await findDishWithRestaurant(db, dishId);
    if (!found) continue;
    if (
      restaurantViolation(toGuardRestaurant(found.restaurant), profile) ||
      dishViolation(toGuardDish(found.dish), profile)
    )
      continue;
    return {
      restaurant: { restaurant_id: found.restaurant.id, name: found.restaurant.name },
      dish: { dish_id: found.dish.id, name: found.dish.name, price: found.dish.price },
      times_ordered: byDish.get(dishId)!.count,
    };
  }
  return null;
}
