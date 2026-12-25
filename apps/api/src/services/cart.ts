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
  type DishRow,
  type LoadedCart,
  type RestaurantRow,
  findDishWithRestaurant,
  loadCart,
  lockCartRow,
  toGuardDish,
  toGuardProfile,
  toGuardRestaurant,
  userContext,
  writeCart,
  writeCartIfVersion,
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
  // No ETA for an empty cart, or for a restaurant in another city (it cannot deliver; checks will refuse it).
  const eta =
    cart.restaurant &&
    cart.lines.length > 0 &&
    cart.restaurant.city === user.profile.city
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
    ...(cart.restaurant && items.length > 0
      ? {
          restaurant: {
            restaurant_id: cart.restaurant.id,
            name: cart.restaurant.name,
            is_open: cart.restaurant.isOpen,
          },
        }
      : {}),
    items,
    subtotal,
    total,
    ...(eta === null ? {} : { eta_minutes: eta }),
    warnings,
  };
}

export async function viewCart(
  deps: CommerceDeps,
  user: AuthUser,
): Promise<CartView> {
  return toCartView(await loadCart(deps.getDb(), user.id), user);
}

const DISH_NOT_FOUND =
  "DISH_NOT_FOUND: there is no such dish. Dish ids look like D0001: use get_menu or search_restaurants to find them.";

/** Optimistic writes before falling back to a locked transaction (only under concurrent writes to one cart). */
const WRITE_ATTEMPTS = 3;

export async function addToCart(
  deps: CommerceDeps,
  user: AuthUser,
  input: AddToCartInput,
): Promise<CartView> {
  const db = deps.getDb();
  const now = deps.now();
  const profile = toGuardProfile(user);
  // The dish and the cart are read in parallel (one round trip). The cart is never locked or written
  // before the cheap checks below pass.
  const cartRead = loadCart(db, user.id);
  cartRead.catch(() => undefined); // awaited below; avoid an unhandled rejection if we fail first
  const found = await findDishWithRestaurant(db, input.dish_id);
  if (!found) throw ApiError.of("DISH_NOT_FOUND", DISH_NOT_FOUND);
  const { dish, restaurant } = found;
  const request = {
    dish: toGuardDish(dish),
    restaurant: toGuardRestaurant(restaurant),
    profile,
    mode: input.mode,
    quantity: input.quantity,
    replaceCart: input.replace_cart,
  };
  // Cheap checks: quantity, restaurant (city, open) and dish (diet, allergens), as on an empty cart.
  const cheap = planAddToCart({ ...request, cart: { restaurantId: null, lines: [] } });
  if (!cheap.ok) fail(cheap.violation);

  let current = await cartRead;
  for (let attempt = 1; attempt <= WRITE_ATTEMPTS; attempt += 1) {
    const plan = planAddToCart({ ...request, cart: toCartState(current) });
    if (!plan.ok) fail(plan.violation);
    const written = await writeCartIfVersion(
      db,
      user.id,
      current.version,
      plan.cart.restaurantId,
      plan.cart.lines,
      now,
    );
    // No re-read: the view is built from what was written.
    if (written)
      return { ...toCartView(applyPlan(current, plan.cart, dish, restaurant), user), ...removalNote(current, input) };
    current = await loadCart(db, user.id);
  }
  return addToCartLocked(deps, user, input, dish, restaurant);
}

/**
 * Quantity 0 on a dish that is not in the cart still succeeds (nothing to remove), but an agent that mixed up
 * dish ids would not notice. Then, and only then, the result says removed=false and lists what the cart holds.
 */
function removalNote(before: LoadedCart, input: AddToCartInput): { removed: false; note: string } | Record<string, never> {
  if (input.mode !== "set" || input.quantity !== 0) return {};
  if (before.lines.some((l) => l.dish.id === input.dish_id)) return {};
  const held = before.lines.map((l) => `${l.dish.id} (${l.dish.name}, qty ${l.qty})`);
  return {
    removed: false,
    note:
      `${input.dish_id} was not in the cart, so nothing was removed. ` +
      (held.length > 0 ? `The cart holds: ${held.join("; ")}. ` : "The cart is empty. ") +
      'To swap a dish: remove the old one with quantity 0 and mode "set", then add the new one ' +
      "(replace_cart=true when the new dish is from another restaurant).",
  };
}

/** The cart rows as the guardrails see them. */
function toCartState(cart: LoadedCart) {
  return {
    restaurantId: cart.restaurant?.id ?? null,
    lines: cart.lines.map((l) => ({ dishId: l.dish.id, qty: l.qty })),
  };
}

/** The loaded cart after a successful plan, without reading it back. */
function applyPlan(
  before: LoadedCart,
  after: { restaurantId: string | null; lines: { dishId: string; qty: number }[] },
  dish: DishRow,
  restaurant: RestaurantRow,
): LoadedCart {
  const known = new Map(before.lines.map((l) => [l.dish.id, l.dish]));
  known.set(dish.id, dish);
  const lines = after.lines
    .map((l) => ({ dish: known.get(l.dishId)!, qty: l.qty }))
    .sort((a, b) => a.dish.id.localeCompare(b.dish.id));
  const cartRestaurant =
    after.restaurantId === null
      ? null
      : after.restaurantId === restaurant.id
        ? restaurant
        : before.restaurant;
  return { cartId: before.cartId, version: before.version + 1, restaurant: cartRestaurant, lines };
}

/** The fallback under heavy contention: lock the cart row, re-plan, write, all in one transaction. */
async function addToCartLocked(
  deps: CommerceDeps,
  user: AuthUser,
  input: AddToCartInput,
  dish: DishRow,
  restaurant: RestaurantRow,
): Promise<CartView> {
  const now = deps.now();
  const after = await deps.getDb().transaction(async (tx) => {
    const cartId = await lockCartRow(tx, user.id, now);
    const current = await loadCart(tx, user.id);
    const plan = planAddToCart({
      cart: toCartState(current),
      dish: toGuardDish(dish),
      restaurant: toGuardRestaurant(restaurant),
      profile: toGuardProfile(user),
      mode: input.mode,
      quantity: input.quantity,
      replaceCart: input.replace_cart,
    });
    if (!plan.ok) fail(plan.violation);
    await writeCart(tx, user.id, cartId, plan.cart.restaurantId, plan.cart.lines, now);
    return { cart: applyPlan(current, plan.cart, dish, restaurant), note: removalNote(current, input) };
  });
  return { ...toCartView(after.cart, user), ...after.note };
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
