// add_to_cart, view_cart, clear (docs/PLAN.md section 9). Every rule comes from the guardrails.
import type { AddToCartInput, CartView } from "@twiggy/shared";
import {
  cartViolation,
  etaMinutes,
  planAddToCart,
  reconfirmation,
  travelMinutes,
} from "../guardrails/index.js";
import { ApiError, fail } from "../http/errors.js";
import type { AuthUser } from "../users/service.js";
import type { CommerceDeps } from "./context.js";
import {
  type LoadedCart,
  findDish,
  findRestaurant,
  loadCart,
  lockCartRow,
  toGuardDish,
  toGuardProfile,
  toGuardRestaurant,
  userContext,
  writeCart,
} from "./data.js";

/** Lines, totals and ETA for a loaded cart. */
export function cartSummary(cart: LoadedCart, user: AuthUser) {
  const items = cart.lines.map(({ dish, qty }) => ({
    dish_id: dish.id,
    name: dish.name,
    qty,
    unit_price: dish.price,
    line_total: dish.price * qty,
  }));
  const subtotal = items.reduce((s, i) => s + i.line_total, 0);
  const eta =
    cart.restaurant && cart.lines.length > 0
      ? etaMinutes(
          Math.max(...cart.lines.map((l) => l.dish.prepMinutes)),
          travelMinutes(cart.restaurant, toGuardProfile(user)),
        )
      : null;
  return { items, subtotal, total: subtotal, eta };
}

export function toCartView(cart: LoadedCart, user: AuthUser): CartView {
  const { items, subtotal, total, eta } = cartSummary(cart, user);
  const warnings: string[] = [];
  if (items.length > 0) {
    const problem = cartViolation(
      cart.restaurant ? toGuardRestaurant(cart.restaurant) : null,
      cart.lines.map((l) => ({ dish: toGuardDish(l.dish), qty: l.qty })),
      toGuardProfile(user),
    );
    if (problem)
      warnings.push(
        `${problem.message} preview_order will refuse this cart until it is fixed.`,
      );
    const money = reconfirmation(total, user.profile.budget);
    if (money.overBudget)
      warnings.push(
        `The total ₹${total} is over the user's budget of ₹${user.profile.budget}.`,
      );
    if (money.highValue) warnings.push(`The total ₹${total} is above ₹2000.`);
    if (money.required)
      warnings.push(
        "place_order will need a second explicit yes from the user (user_reconfirmed=true).",
      );
  }
  return {
    user_context: userContext(user),
    restaurant:
      cart.restaurant && items.length > 0
        ? {
            restaurant_id: cart.restaurant.id,
            name: cart.restaurant.name,
            is_open: cart.restaurant.isOpen,
          }
        : null,
    items,
    subtotal,
    total,
    eta_minutes: eta,
    warnings,
  };
}

export async function viewCart(
  deps: CommerceDeps,
  user: AuthUser,
): Promise<CartView> {
  return toCartView(await loadCart(deps.getDb(), user.id), user);
}

export async function addToCart(
  deps: CommerceDeps,
  user: AuthUser,
  input: AddToCartInput,
): Promise<CartView> {
  const db = deps.getDb();
  const now = deps.now();
  const dish = await findDish(db, input.dish_id);
  if (!dish)
    throw ApiError.of(
      "DISH_NOT_FOUND",
      `DISH_NOT_FOUND: there is no dish ${input.dish_id}. Use get_menu or search_restaurants to find dish ids.`,
    );
  const restaurant = await findRestaurant(db, dish.restaurantId);
  if (!restaurant) throw new Error(`dish ${dish.id} has no restaurant`);

  await db.transaction(async (tx) => {
    const cartId = await lockCartRow(tx, user.id, now);
    const current = await loadCart(tx, user.id);
    const plan = planAddToCart({
      cart: {
        restaurantId: current.restaurant?.id ?? null,
        lines: current.lines.map((l) => ({ dishId: l.dish.id, qty: l.qty })),
      },
      dish: toGuardDish(dish),
      restaurant: toGuardRestaurant(restaurant),
      profile: toGuardProfile(user),
      mode: input.mode,
      quantity: input.quantity,
      replaceCart: input.replace_cart,
    });
    if (!plan.ok) fail(plan.violation);
    await writeCart(
      tx,
      user.id,
      cartId,
      plan.cart.restaurantId,
      plan.cart.lines,
      now,
    );
  });
  return viewCart(deps, user);
}

export async function clearCart(
  deps: CommerceDeps,
  user: AuthUser,
): Promise<CartView> {
  const now = deps.now();
  await deps.getDb().transaction(async (tx) => {
    const cartId = await lockCartRow(tx, user.id, now);
    await writeCart(tx, user.id, cartId, null, [], now);
  });
  return viewCart(deps, user);
}
