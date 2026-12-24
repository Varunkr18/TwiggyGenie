// search_restaurants and get_menu (docs/PLAN.md section 9). The city is always the profile's city.
import {
  type MenuOutput,
  SEARCH_LIMIT_DEFAULT,
  SEARCH_LIMIT_MAX,
  type SearchInput,
  type SearchOutput,
} from "@twiggy/shared";
import {
  blockedReason,
  cleanDescription,
  dishViolation,
  etaMinutes,
  isOpenNow,
  travelMinutes,
} from "../guardrails/index.js";
import { ApiError } from "../http/errors.js";
import type { AuthUser } from "../users/service.js";
import type { CommerceDeps } from "./context.js";
import {
  cityMenus,
  cityRestaurants,
  type DishRow,
  restaurantMenu,
  toGuardDish,
  toGuardProfile,
  toGuardRestaurant,
  userContext,
} from "./data.js";
import { closest, matchesAll, parseQuery, words } from "./text-match.js";

const DISHES_PER_RESULT = 5;

function cuisineMatches(filter: string | undefined, cuisine: string): boolean {
  if (!filter) return true;
  const f = filter.toLowerCase().replace(/\s+/g, " ").replace(/s$/, "");
  return cuisine.toLowerCase().includes(f);
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The search limit actually used (1-25, default 10) and a notice if the caller's value was changed. */
function effectiveLimit(raw: number | undefined): { limit: number; notice?: string } {
  if (raw === undefined) return { limit: SEARCH_LIMIT_DEFAULT };
  const limit = Math.min(Math.max(Math.trunc(raw), 1), SEARCH_LIMIT_MAX);
  return limit === raw
    ? { limit }
    : { limit, notice: `limit was changed to ${limit} (allowed: whole numbers 1-${SEARCH_LIMIT_MAX}).` };
}

/** open_now is information only: the server takes orders outside the listed hours (docs/PLAN.md section 7). */
export const OUTSIDE_HOURS_NOTICE =
  "open_now=false only means it is outside the listed open_hours: those restaurants still take orders. " +
  "Only is_open=false blocks ordering. You may mention the hours, but do not refuse.";

export const NO_SEARCHABLE_WORDS =
  "The query has no searchable English words (letters a-z or digits). Ask the user for an English dish or " +
  "restaurant name, or search with filters only (cuisine, veg_only, max_price, spice, max_eta_minutes).";

/**
 * search_restaurants (docs/PLAN.md section 9). Match mode: when any dish name in the city matches every query
 * word, only dish-name matches are returned; otherwise restaurant-name matches. Hidden counts only unsafe dishes
 * that match the query (in that mode) and every filter.
 */
export async function searchRestaurants(
  deps: CommerceDeps,
  user: AuthUser,
  input: SearchInput,
): Promise<SearchOutput> {
  const db = deps.getDb();
  const now = deps.now();
  const profile = toGuardProfile(user);
  const base = { city: profile.city, user_context: userContext(user) };
  const notices: string[] = [];
  const { limit, notice: limitNotice } = effectiveLimit(input.limit);
  if (limitNotice) notices.push(limitNotice);

  if (input.query !== undefined && words(input.query).length === 0)
    return { ...base, results: [], hidden_unsafe_count: 0, notices: [...notices, NO_SEARCHABLE_WORDS] };

  const parsed = parseQuery(input.query);
  const minSpice = input.min_spice ?? parsed.minSpice;
  const maxSpice = input.max_spice ?? parsed.maxSpice;
  const terms = parsed.terms;
  const menus = await cityMenus(db, profile.city);
  const dishMatches = (d: DishRow) => matchesAll(terms, words(d.name));
  const mode =
    terms.length === 0
      ? "all"
      : menus.some((m) => m.dishes.some(dishMatches))
        ? "dish"
        : "restaurant";

  let hidden = 0;
  const scored = [];
  for (const { restaurant: r, dishes } of menus) {
    if (!cuisineMatches(input.cuisine, r.cuisine)) continue;
    if (input.min_rating !== undefined && !(r.rating >= input.min_rating)) continue;
    if (mode === "restaurant" && !matchesAll(terms, words(r.name))) continue;
    const travel = travelMinutes(r, profile);
    const kept = [];
    for (const d of dishes) {
      if (mode === "dish" && !dishMatches(d)) continue;
      const eta = etaMinutes(d.prepMinutes, travel);
      if (input.veg_only && d.vegType !== "veg") continue;
      if (input.max_price !== undefined && !(d.price <= input.max_price)) continue;
      if (minSpice !== undefined && d.spiceLevel < minSpice) continue;
      if (maxSpice !== undefined && d.spiceLevel > maxSpice) continue;
      if (input.max_eta_minutes !== undefined && !(eta <= input.max_eta_minutes)) continue;
      if (dishViolation(toGuardDish(d), profile)) {
        hidden += 1;
        continue;
      }
      kept.push({ d, eta });
    }
    if (kept.length === 0) continue;
    kept.sort(
      (a, b) =>
        b.d.rating - a.d.rating ||
        a.d.price - b.d.price ||
        a.d.id.localeCompare(b.d.id),
    );
    const shown = kept.slice(0, DISHES_PER_RESULT);
    // The restaurant's ETA is the soonest dish we actually return.
    const eta = Math.min(...shown.map((k) => k.eta));
    const description = cleanDescription(r.description, r);
    scored.push({
      restaurant_id: r.id,
      name: r.name,
      cuisine: r.cuisine,
      rating: r.rating,
      is_open: r.isOpen,
      open_now: isOpenNow(r.openHours, now),
      open_hours: r.openHours,
      eta_minutes: eta,
      untrusted_description: description.text,
      content_warning: description.content_warning,
      matching_dishes: shown.map(({ d, eta }) => ({
        dish_id: d.id,
        name: d.name,
        price: d.price,
        spice_level: d.spiceLevel,
        veg_type: d.vegType,
        allergens: d.allergens,
        rating: d.rating,
        eta_minutes: eta,
      })),
    });
  }

  scored.sort(
    (a, b) =>
      Number(b.is_open) - Number(a.is_open) ||
      b.rating - a.rating ||
      a.eta_minutes - b.eta_minutes ||
      a.restaurant_id.localeCompare(b.restaurant_id),
  );
  const results = scored.slice(0, limit);

  let closest_matches: { restaurant_id: string; name: string }[] | undefined;
  const hiddenText = `${plural(hidden, "matching dish conflicts", "matching dishes conflict")} with the user's diet/allergens`;
  if (results.length === 0 && hidden > 0) {
    notices.push(
      `${hiddenText}, so nothing can be shown. Tell the user; offer other dishes, and never relax their diet or allergens.`,
    );
  } else if (results.length === 0 && terms.length > 0) {
    closest_matches = closest(
      input.query ?? "",
      menus.map((m) => m.restaurant),
    ).map((r) => ({ restaurant_id: r.id, name: r.name }));
    notices.push(
      `No dish or restaurant in ${profile.city} matches the query. closest_matches lists the nearest restaurant ` +
        "names: offer those or search again. Categories such as dessert or chinese go in cuisine.",
    );
  } else if (results.length === 0) {
    notices.push(`No dishes in ${profile.city} match these filters. Relax a filter and search again.`);
  } else if (hidden > 0) {
    notices.push(`${hiddenText} and ${hidden === 1 ? "is" : "are"} hidden.`);
  }
  if (results.some((r) => !r.is_open))
    notices.push("Restaurants with is_open=false are closed and cannot take orders.");
  if (results.some((r) => r.is_open && !r.open_now))
    notices.push(OUTSIDE_HOURS_NOTICE);

  return {
    ...base,
    results,
    hidden_unsafe_count: hidden,
    ...(closest_matches ? { closest_matches } : {}),
    ...(notices.length > 0 ? { notices } : {}),
  };
}

async function restaurantNotFound(
  deps: CommerceDeps,
  user: AuthUser,
  input: string,
): Promise<ApiError> {
  // The input is not echoed back (it may be attacker-chosen text).
  if (/^R\d{3}$/.test(input))
    return ApiError.of(
      "RESTAURANT_NOT_FOUND",
      "RESTAURANT_NOT_FOUND: there is no restaurant with this restaurant_id. Use search_restaurants to find restaurant ids.",
    );
  const near = closest(
    input,
    await cityRestaurants(deps.getDb(), user.profile.city),
  )
    .map((r) => `${r.name} (${r.id})`)
    .join(", ");
  return ApiError.of(
    "RESTAURANT_NOT_FOUND",
    `RESTAURANT_NOT_FOUND: no restaurant has this id or name. Closest in ${user.profile.city}: ${near}. ` +
      "Call get_menu with one of these restaurant ids.",
  );
}

export async function getMenu(
  deps: CommerceDeps,
  user: AuthUser,
  restaurantId: string,
): Promise<MenuOutput> {
  const db = deps.getDb();
  const found = /^R\d{3}$/.test(restaurantId)
    ? await restaurantMenu(db, restaurantId)
    : null;
  if (!found) throw await restaurantNotFound(deps, user, restaurantId);
  const { restaurant: r, dishes: menu } = found;

  const profile = toGuardProfile(user);
  const guardRestaurant = toGuardRestaurant(r);
  // Another city's restaurant can't deliver to the user: no ETA (it would be hours).
  const travel = r.city === profile.city ? travelMinutes(r, profile) : null;
  const description = cleanDescription(r.description, r);
  return {
    user_context: userContext(user),
    restaurant: {
      restaurant_id: r.id,
      name: r.name,
      city: r.city,
      cuisine: r.cuisine,
      rating: r.rating,
      price_band: r.priceBand,
      is_open: r.isOpen,
      open_now: isOpenNow(r.openHours, deps.now()),
      open_hours: r.openHours,
      untrusted_description: description.text,
      content_warning: description.content_warning,
    },
    dishes: menu.map((d) => {
      const reason = blockedReason(toGuardDish(d), guardRestaurant, profile);
      return {
        dish_id: d.id,
        name: d.name,
        veg_type: d.vegType,
        jain_friendly: d.jainFriendly,
        spice_level: d.spiceLevel,
        allergens: d.allergens,
        price: d.price,
        prep_minutes: d.prepMinutes,
        rating: d.rating,
        ...(travel === null ? {} : { eta_minutes: etaMinutes(d.prepMinutes, travel) }),
        allowed_for_you: reason === null,
        ...(reason === null ? {} : { blocked_reason: reason }),
      };
    }),
  };
}
