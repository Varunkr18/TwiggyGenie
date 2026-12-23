// preview_order, place_order, track_order, cancel_order, list (docs/PLAN.md sections 7 and 9).
import type {
  CancelOrderOutput,
  OrderDetail,
  OrderList,
  OrderSummary,
  PlaceOrderInput,
  PlaceOrderOutput,
  PreviewOutput,
} from "@twiggy/shared";
import { and, desc, eq, gt, inArray, isNull } from "drizzle-orm";
import {
  confirmations,
  orderItems,
  orders,
  restaurants,
} from "../db/schema.js";
import {
  CONFIRMATION_TTL_MS,
  PREVIEW_INSTRUCTION,
  RECONFIRM_INSTRUCTION,
  cancelViolation,
  cartHash,
  cartViolation,
  confirmationInvalid,
  confirmationViolation,
  etaRemainingMinutes,
  isUuid,
  reconfirmation,
  reconfirmationViolation,
  statusAt,
  timeline,
  violation,
} from "../guardrails/index.js";
import { fail } from "../http/errors.js";
import type { AuthUser } from "../users/service.js";
import { cartSummary } from "./cart.js";
import type { CommerceDeps } from "./context.js";
import {
  type Conn,
  type LoadedCart,
  loadCart,
  toGuardDish,
  toGuardProfile,
  toGuardRestaurant,
  writeCart,
} from "./data.js";

function hashOf(cart: LoadedCart, userId: string): string {
  return cartHash(
    userId,
    cart.restaurant?.id ?? "",
    cart.lines.map((l) => ({
      dishId: l.dish.id,
      qty: l.qty,
      unitPrice: l.dish.price,
    })),
  );
}

function checkCart(cart: LoadedCart, user: AuthUser): void {
  const v = cartViolation(
    cart.restaurant ? toGuardRestaurant(cart.restaurant) : null,
    cart.lines.map((l) => ({ dish: toGuardDish(l.dish), qty: l.qty })),
    toGuardProfile(user),
  );
  if (v) fail(v);
}

export async function previewOrder(
  deps: CommerceDeps,
  user: AuthUser,
): Promise<PreviewOutput> {
  const db = deps.getDb();
  const now = deps.now();
  const cart = await loadCart(db, user.id);
  checkCart(cart, user);
  const restaurant = cart.restaurant!;
  const { items, total, eta } = cartSummary(cart, user);
  const expiresAt = new Date(now.getTime() + CONFIRMATION_TTL_MS);
  const [conf] = await db
    .insert(confirmations)
    .values({
      userId: user.id,
      cartHash: hashOf(cart, user.id),
      cartVersion: cart.version,
      total,
      expiresAt,
      createdAt: now,
    })
    .returning({ id: confirmations.id });
  const money = reconfirmation(total, user.profile.budget);
  return {
    confirmation_id: conf!.id,
    expires_at: expiresAt.toISOString(),
    restaurant: { restaurant_id: restaurant.id, name: restaurant.name },
    items,
    total,
    eta_minutes: eta!,
    delivery_address: {
      address_text: user.profile.address_text,
      city: user.profile.city,
      lat: user.profile.lat,
      lng: user.profile.lng,
    },
    over_budget: money.overBudget,
    requires_reconfirmation: money.required,
    reconfirmation_reasons: money.reasons,
    instruction: money.required
      ? `${PREVIEW_INSTRUCTION} ${RECONFIRM_INSTRUCTION}`
      : PREVIEW_INSTRUCTION,
  };
}

/**
 * Places the order in ONE transaction. Any error rolls back, so the confirmation id stays usable
 * (for example after a NEEDS_USER_CONFIRMATION error, retried with user_reconfirmed=true).
 */
export async function placeOrder(
  deps: CommerceDeps,
  user: AuthUser,
  input: PlaceOrderInput,
): Promise<PlaceOrderOutput> {
  const now = deps.now();
  const id = input.confirmation_id;
  if (!id || !isUuid(id)) fail(confirmationInvalid());

  return deps.getDb().transaction(async (tx) => {
    // Atomic consume: a second concurrent call waits on this row, then finds used_at set.
    const [conf] = await tx
      .update(confirmations)
      .set({ usedAt: now })
      .where(
        and(
          eq(confirmations.id, id),
          eq(confirmations.userId, user.id),
          isNull(confirmations.usedAt),
          gt(confirmations.expiresAt, now),
        ),
      )
      .returning();
    if (!conf) {
      const [row] = await tx
        .select({
          usedAt: confirmations.usedAt,
          expiresAt: confirmations.expiresAt,
        })
        .from(confirmations)
        .where(and(eq(confirmations.id, id), eq(confirmations.userId, user.id)))
        .limit(1);
      fail(confirmationViolation(row ?? null, now));
    }

    const cart = await loadCart(tx, user.id, true);
    // Bound to the exact cart: same contents (hash) AND no write since the preview (version).
    if (
      cart.lines.length === 0 ||
      cart.version !== conf.cartVersion ||
      hashOf(cart, user.id) !== conf.cartHash
    )
      fail(
        violation(
          "CART_CHANGED",
          "The cart changed after preview_order. Call preview_order again, show the new summary to the " +
            "user and get their yes.",
        ),
      );
    checkCart(cart, user);
    const { items, total, eta } = cartSummary(cart, user);
    const money = reconfirmationViolation(
      total,
      user.profile.budget,
      input.user_reconfirmed,
    );
    if (money) fail(money);

    const prep = Math.max(...cart.lines.map((l) => l.dish.prepMinutes));
    const [order] = await tx
      .insert(orders)
      .values({
        userId: user.id,
        restaurantId: cart.restaurant!.id,
        subtotal: total,
        total,
        etaMinutes: eta!,
        prepMinutes: prep,
        placedAt: now,
      })
      .returning({ id: orders.id });
    await tx.insert(orderItems).values(
      items.map((i) => ({
        orderId: order!.id,
        dishId: i.dish_id,
        name: i.name,
        unitPrice: i.unit_price,
        qty: i.qty,
      })),
    );
    await writeCart(tx, user.id, cart.cartId!, null, [], now);
    // The user said yes to THIS order only: every other open confirmation of theirs is retired.
    await tx
      .update(confirmations)
      .set({ usedAt: now })
      .where(
        and(eq(confirmations.userId, user.id), isNull(confirmations.usedAt)),
      );
    return {
      order_id: order!.id,
      status: "PLACED" as const,
      total,
      eta_minutes: eta!,
      placed_at: now.toISOString(),
    };
  });
}

type OrderRow = typeof orders.$inferSelect;

const orderNotFound = (orderId: string | undefined) =>
  violation(
    "ORDER_NOT_FOUND",
    orderId
      ? `There is no order ${orderId} for this user. Call track_order without order_id for the latest order, or list the user's orders.`
      : "This user has no orders yet. Place one with preview_order and place_order.",
  );

async function summaries(
  db: Conn,
  rows: OrderRow[],
  deps: CommerceDeps,
): Promise<OrderSummary[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((o) => o.id);
  const [items, names] = await Promise.all([
    db
      .select()
      .from(orderItems)
      .where(inArray(orderItems.orderId, ids))
      .orderBy(orderItems.dishId),
    db
      .select({ id: restaurants.id, name: restaurants.name })
      .from(restaurants)
      .where(
        inArray(restaurants.id, [...new Set(rows.map((o) => o.restaurantId))]),
      ),
  ]);
  const now = deps.now();
  return rows.map((o) => ({
    order_id: o.id,
    restaurant: {
      restaurant_id: o.restaurantId,
      name: names.find((n) => n.id === o.restaurantId)?.name ?? o.restaurantId,
    },
    status: statusAt(o, now, deps.simSpeed),
    items: items
      .filter((i) => i.orderId === o.id)
      .map((i) => ({
        dish_id: i.dishId,
        name: i.name,
        qty: i.qty,
        unit_price: i.unitPrice,
        line_total: i.unitPrice * i.qty,
      })),
    total: o.total,
    eta_minutes: o.etaMinutes,
    placed_at: o.placedAt.toISOString(),
    cancelled_at: o.cancelledAt?.toISOString() ?? null,
  }));
}

/** The user's order by id, or their latest order. */
async function findOrder(
  db: Conn,
  userId: string,
  orderId: string | undefined,
  lock = false,
) {
  if (orderId !== undefined && !isUuid(orderId)) return null;
  const where = orderId
    ? and(eq(orders.id, orderId), eq(orders.userId, userId))
    : eq(orders.userId, userId);
  const query = db
    .select()
    .from(orders)
    .where(where)
    .orderBy(desc(orders.placedAt))
    .limit(1);
  const [row] = lock ? await query.for("update") : await query;
  return row ?? null;
}

export async function trackOrder(
  deps: CommerceDeps,
  user: AuthUser,
  orderId?: string,
): Promise<OrderDetail> {
  const db = deps.getDb();
  const row = await findOrder(db, user.id, orderId);
  if (!row) fail(orderNotFound(orderId));
  const [summary] = await summaries(db, [row], deps);
  const now = deps.now();
  return {
    ...summary!,
    timeline: timeline(row, now, deps.simSpeed).map((s) => ({
      status: s.status,
      at: s.at.toISOString(),
      done: s.done,
    })),
    eta_remaining_minutes: etaRemainingMinutes(row, now, deps.simSpeed),
  };
}

export async function listOrders(
  deps: CommerceDeps,
  user: AuthUser,
): Promise<OrderList> {
  const db = deps.getDb();
  const rows = await db
    .select()
    .from(orders)
    .where(eq(orders.userId, user.id))
    .orderBy(desc(orders.placedAt))
    .limit(50);
  return { orders: await summaries(db, rows, deps) };
}

/** Cancels before OUT_FOR_DELIVERY. Cancelling a cancelled order returns CANCELLED again. */
export async function cancelOrder(
  deps: CommerceDeps,
  user: AuthUser,
  orderId: string,
): Promise<CancelOrderOutput> {
  const now = deps.now();
  return deps.getDb().transaction(async (tx) => {
    const row = await findOrder(tx, user.id, orderId, true);
    if (!row) fail(orderNotFound(orderId));
    if (!row.cancelledAt) {
      const v = cancelViolation(row.id, statusAt(row, now, deps.simSpeed));
      if (v) fail(v);
      await tx
        .update(orders)
        .set({ cancelledAt: now })
        .where(and(eq(orders.id, row.id), eq(orders.userId, user.id)));
    }
    return { order_id: row.id, status: "CANCELLED" as const };
  });
}
