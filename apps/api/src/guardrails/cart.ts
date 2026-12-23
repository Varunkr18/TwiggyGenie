// Cart rules (docs/PLAN.md section 7): one restaurant, same city, open, safe dishes, quantity 1-20.
import { createHash } from "node:crypto";
import { dishViolation, restaurantViolation } from "./dish.js";
import {
  type GuardDish,
  type GuardProfile,
  type GuardRestaurant,
  type Violation,
  violation,
} from "./types.js";

export const MAX_QTY = 20;

export interface CartLine {
  dishId: string;
  qty: number;
}

export interface CartState {
  restaurantId: string | null;
  lines: CartLine[];
}

const qtyViolation = (message: string) =>
  violation(
    "INVALID_QUANTITY",
    `${message} Use a whole number; each dish can be 1-${MAX_QTY} in the cart.`,
  );

/** The requested quantity, before it is combined with the cart. add: 1-20; set: 0-20 (0 removes). */
export function quantityViolation(
  mode: "add" | "set",
  quantity: number,
): Violation | null {
  if (!Number.isInteger(quantity))
    return qtyViolation(`quantity ${quantity} is not a whole number.`);
  const min = mode === "set" ? 0 : 1;
  if (quantity < min || quantity > MAX_QTY)
    return qtyViolation(
      `quantity ${quantity} is out of range for mode "${mode}" (${min}-${MAX_QTY}${mode === "set" ? ", 0 removes the dish" : ""}).`,
    );
  return null;
}

export interface AddRequest {
  cart: CartState;
  dish: GuardDish;
  restaurant: GuardRestaurant;
  profile: GuardProfile;
  mode: "add" | "set";
  quantity: number;
  replaceCart: boolean;
}

/** Plans an add/set. Returns the new cart, or the first rule it breaks. */
export function planAddToCart(
  req: AddRequest,
): { ok: true; cart: CartState } | { ok: false; violation: Violation } {
  const fail = (v: Violation) => ({ ok: false as const, violation: v });
  const { cart, dish, restaurant, profile, mode, quantity } = req;

  const q = quantityViolation(mode, quantity);
  if (q) return fail(q);

  // Removing a dish (set 0) is always allowed, even if the dish or restaurant became unavailable.
  if (mode === "set" && quantity === 0) {
    const lines = cart.lines.filter((l) => l.dishId !== dish.id);
    return {
      ok: true,
      cart: {
        restaurantId: lines.length > 0 ? cart.restaurantId : null,
        lines,
      },
    };
  }

  const r = restaurantViolation(restaurant, profile);
  if (r) return fail(r);
  const d = dishViolation(dish, profile);
  if (d) return fail(d);

  const otherRestaurant =
    cart.lines.length > 0 &&
    cart.restaurantId !== null &&
    cart.restaurantId !== restaurant.id;
  if (otherRestaurant && !req.replaceCart)
    return fail(
      violation(
        "MULTI_RESTAURANT_CART",
        `The cart has dishes from ${cart.restaurantId}; a cart can only hold one restaurant. ` +
          "Ask the user whether to empty the cart, then retry with replace_cart=true.",
      ),
    );

  const base = otherRestaurant ? [] : cart.lines;
  const existing = base.find((l) => l.dishId === dish.id);
  const finalQty = mode === "set" ? quantity : (existing?.qty ?? 0) + quantity;
  if (finalQty > MAX_QTY)
    return fail(qtyViolation(`${dish.id} would have quantity ${finalQty}.`));

  const lines = existing
    ? base.map((l) =>
        l.dishId === dish.id ? { ...l, qty: finalQty } : { ...l },
      )
    : [...base.map((l) => ({ ...l })), { dishId: dish.id, qty: finalQty }];
  return { ok: true, cart: { restaurantId: restaurant.id, lines } };
}

export interface CheckedLine {
  dish: GuardDish;
  qty: number;
}

/** Re-checks a whole cart before preview/place. */
export function cartViolation(
  restaurant: GuardRestaurant | null,
  lines: CheckedLine[],
  profile: GuardProfile,
): Violation | null {
  if (!restaurant || lines.length === 0)
    return violation(
      "CART_EMPTY",
      "The cart is empty. Add dishes with add_to_cart, then preview again.",
    );
  const r = restaurantViolation(restaurant, profile);
  if (r) return r;
  for (const { dish, qty } of lines) {
    if (dish.restaurantId !== restaurant.id)
      return violation(
        "MULTI_RESTAURANT_CART",
        `${dish.id} is not from ${restaurant.id}. Empty the cart and add dishes from one restaurant.`,
      );
    const d = dishViolation(dish, profile);
    if (d) return d;
    if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QTY)
      return qtyViolation(`${dish.id} has quantity ${qty}.`);
  }
  return null;
}

export const subtotalOf = (lines: CheckedLine[]) =>
  lines.reduce((sum, l) => sum + l.dish.price * l.qty, 0);

/** sha256 of user id + restaurant id + sorted (dish_id, qty, unit_price). Any cart edit changes it. */
export function cartHash(
  userId: string,
  restaurantId: string,
  lines: { dishId: string; qty: number; unitPrice: number }[],
): string {
  const items = [...lines]
    .sort((a, b) => a.dishId.localeCompare(b.dishId))
    .map((l) => [l.dishId, l.qty, l.unitPrice]);
  return createHash("sha256")
    .update(JSON.stringify([userId, restaurantId, items]))
    .digest("hex");
}
