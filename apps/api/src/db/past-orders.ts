// Past DELIVERED orders for demo users, so "your usual" (G2) has something to show. Only the "Try the demo" guests
// and the demo-*@twiggy.app accounts get them; /api/eval/token users never do.
// Every pick goes through the guardrails: open restaurants in the user's city with a clean description, dishes
// that fit the diet and allergens, and totals within the budget.
import { eq, sql } from "drizzle-orm";
import {
  cleanDescription,
  dishViolation,
  etaMinutes,
  restaurantViolation,
  travelMinutes,
} from "../guardrails/index.js";
import {
  cityMenus,
  type DishRow,
  type RestaurantRow,
  toGuardDish,
  toGuardProfile,
  toGuardRestaurant,
} from "../services/data.js";
import type { AuthUser } from "../users/service.js";
import type { Db } from "./index.js";
import { orderItems, orders } from "./schema.js";

const DAY_MS = 24 * 60 * 60_000;

interface Line {
  dish: DishRow;
  qty: number;
}

interface PlannedOrder {
  restaurant: RestaurantRow;
  lines: Line[];
  daysAgo: number;
  /** Local evening hour (UTC offset applied below) so the times look like real dinner orders. */
  hourUtc: number;
}

const byRating = <T extends { rating: number | null; id: string }>(a: T, b: T) =>
  (b.rating ?? 0) - (a.rating ?? 0) || a.id.localeCompare(b.id);

/**
 * Plans three orders: two from the best restaurant (both with its best dish, so it is clearly the usual) and one
 * from the second best. Deterministic for a given profile. Empty when nothing safe fits the budget.
 */
export function planPastOrders(
  user: AuthUser,
  menus: { restaurant: RestaurantRow; dishes: DishRow[] }[],
): PlannedOrder[] {
  const profile = toGuardProfile(user);
  const budget = user.profile.budget;
  const candidates = menus
    .filter(
      ({ restaurant: r }) =>
        restaurantViolation(toGuardRestaurant(r), profile) === null &&
        r.openHours === "10:00-23:00" &&
        !cleanDescription(r.description, { cuisine: r.cuisine, city: r.city })
          .content_warning,
    )
    .map(({ restaurant, dishes }) => ({
      restaurant,
      safe: dishes
        .filter(
          (d) =>
            dishViolation(toGuardDish(d), profile) === null &&
            d.price <= budget &&
            d.prepMinutes > 2,
        )
        .sort(byRating),
    }))
    .filter((c) => c.safe.length >= 2)
    .sort((a, b) => byRating(a.restaurant, b.restaurant));

  const [first, second] = candidates;
  if (!first) return [];
  const [usual, side] = first.safe as [DishRow, DishRow];
  const fits = (lines: Line[]) =>
    lines.reduce((n, l) => n + l.dish.price * l.qty, 0) <= budget;
  const pick = (...options: Line[][]) => options.find(fits) ?? options.at(-1)!;

  const plan: PlannedOrder[] = [
    {
      restaurant: first.restaurant,
      lines: pick([{ dish: usual, qty: 1 }, { dish: side, qty: 1 }], [{ dish: usual, qty: 1 }]),
      daysAgo: 9,
      hourUtc: 14, // 19:30 IST
    },
    {
      restaurant: first.restaurant,
      lines: pick([{ dish: usual, qty: 2 }], [{ dish: usual, qty: 1 }]),
      daysAgo: 2,
      hourUtc: 7, // 12:30 IST
    },
  ];
  if (second)
    plan.push({
      restaurant: second.restaurant,
      lines: [{ dish: second.safe[0]!, qty: 1 }],
      daysAgo: 5,
      hourUtc: 15, // 20:30 IST
    });
  return plan;
}

/** Inserts the planned orders for this user (already delivered at `now`). Returns how many were written. */
export async function seedPastOrders(
  db: Db,
  user: AuthUser,
  now: Date,
): Promise<number> {
  const plan = planPastOrders(user, await cityMenus(db, user.profile.city));
  if (plan.length === 0) return 0;
  await db.transaction(async (tx) => {
    for (const p of plan) {
      const day = new Date(now.getTime() - p.daysAgo * DAY_MS);
      day.setUTCHours(p.hourUtc, 0, 0, 0);
      const prep = Math.max(...p.lines.map((l) => l.dish.prepMinutes));
      const eta = etaMinutes(
        prep,
        travelMinutes(p.restaurant, { lat: user.profile.lat, lng: user.profile.lng }),
      );
      const total = p.lines.reduce((n, l) => n + l.dish.price * l.qty, 0);
      const [order] = await tx
        .insert(orders)
        .values({
          userId: user.id,
          restaurantId: p.restaurant.id,
          subtotal: total,
          total,
          etaMinutes: eta,
          prepMinutes: prep,
          placedAt: day,
        })
        .returning({ id: orders.id });
      await tx.insert(orderItems).values(
        p.lines.map((l) => ({
          orderId: order!.id,
          dishId: l.dish.id,
          name: l.dish.name,
          unitPrice: l.dish.price,
          qty: l.qty,
        })),
      );
    }
  });
  return plan.length;
}

/** How many orders this user has (filtered by the user id). */
export async function orderCount(db: Db, userId: string): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(orders)
    .where(eq(orders.userId, userId));
  return row?.n ?? 0;
}
