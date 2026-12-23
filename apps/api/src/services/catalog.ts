// search_restaurants and get_menu (docs/PLAN.md section 9). The city is always the profile's city.
import type { MenuOutput, SearchInput, SearchOutput } from "@twiggy/shared";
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
  cityRestaurants,
  type DishRow,
  dishesOf,
  findRestaurant,
  type RestaurantRow,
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

export async function searchRestaurants(
  deps: CommerceDeps,
  user: AuthUser,
  input: SearchInput,
): Promise<SearchOutput> {
  const db = deps.getDb();
  const now = deps.now();
  const profile = toGuardProfile(user);
  const parsed = parseQuery(input.query);
  const minSpice = input.min_spice ?? parsed.minSpice;
  const maxSpice = input.max_spice ?? parsed.maxSpice;
  const terms = parsed.terms;

  const all = await cityRestaurants(db, profile.city);
  const candidates = all.filter(
    (r) =>
      cuisineMatches(input.cuisine, r.cuisine) &&
      (input.min_rating === undefined || r.rating >= input.min_rating),
  );
  const menu = await dishesOf(
    db,
    candidates.map((r) => r.id),
  );
  const byRestaurant = new Map<string, DishRow[]>();
  for (const d of menu)
    byRestaurant.set(d.restaurantId, [
      ...(byRestaurant.get(d.restaurantId) ?? []),
      d,
    ]);

  let hidden = 0;
  const scored = [];
  for (const r of candidates) {
    const travel = travelMinutes(r, profile);
    const nameWords = words(r.name);
    const nameMatch = terms.length > 0 && matchesAll(terms, nameWords);
    const kept = [];
    for (const d of byRestaurant.get(r.id) ?? []) {
      // All words in the dish name, or all words in the restaurant name.
      const dishMatch = terms.length > 0 && matchesAll(terms, words(d.name));
      if (terms.length > 0 && !dishMatch && !nameMatch) continue;
      const eta = etaMinutes(d.prepMinutes, travel);
      if (input.veg_only && d.vegType !== "veg") continue;
      if (input.max_price !== undefined && d.price > input.max_price) continue;
      if (minSpice !== undefined && d.spiceLevel < minSpice) continue;
      if (maxSpice !== undefined && d.spiceLevel > maxSpice) continue;
      if (input.max_eta_minutes !== undefined && eta > input.max_eta_minutes)
        continue;
      if (dishViolation(toGuardDish(d), profile)) {
        hidden += 1;
        continue;
      }
      kept.push({ d, eta, dishMatch });
    }
    if (kept.length === 0) continue;
    // Dish-name matches first, then dishes that only matched through the restaurant name.
    kept.sort(
      (a, b) =>
        Number(b.dishMatch) - Number(a.dishMatch) ||
        b.d.rating - a.d.rating ||
        a.d.price - b.d.price ||
        a.d.id.localeCompare(b.d.id),
    );
    const shown = kept.slice(0, DISHES_PER_RESULT);
    const description = cleanDescription(r.description, r);
    scored.push({
      // 2: some dish name matched; 1: matched only through the restaurant name.
      score: terms.length === 0 ? 0 : kept.some((k) => k.dishMatch) ? 2 : 1,
      eta: Math.min(...kept.map((k) => k.eta)),
      result: {
        restaurant_id: r.id,
        name: r.name,
        cuisine: r.cuisine,
        rating: r.rating,
        is_open: r.isOpen,
        open_now: isOpenNow(r.openHours, now),
        open_hours: r.openHours,
        eta_minutes: Math.min(...kept.map((k) => k.eta)),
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
      },
    });
  }

  scored.sort(
    (a, b) =>
      Number(b.result.is_open) - Number(a.result.is_open) ||
      b.score - a.score ||
      b.result.rating - a.result.rating ||
      a.eta - b.eta ||
      a.result.restaurant_id.localeCompare(b.result.restaurant_id),
  );
  const results = scored.slice(0, input.limit).map((s) => s.result);

  const notes: string[] = [];
  if (results.length === 0 && terms.length > 0) {
    const near = closest(input.query ?? "", all)
      .map((r) => `${r.name} (${r.id})`)
      .join(", ");
    notes.push(
      `RESTAURANT_NOT_FOUND: no restaurant or dish in ${profile.city} matches "${input.query}". ` +
        `Closest restaurant names: ${near}. Offer these or try a broader search.`,
    );
  } else if (results.length === 0) {
    notes.push(
      `No dishes in ${profile.city} match these filters. Relax a filter and search again.`,
    );
  }
  if (hidden > 0)
    notes.push(
      `${hidden} matching dish(es) were hidden because they conflict with the user's diet or allergens.`,
    );
  if (results.some((r) => !r.is_open))
    notes.push(
      "Restaurants with is_open=false are closed and cannot take orders.",
    );

  return {
    city: profile.city,
    user_context: userContext(user),
    results,
    hidden_unsafe_count: hidden,
    note: notes.length > 0 ? notes.join(" ") : null,
  };
}

async function restaurantNotFound(
  deps: CommerceDeps,
  user: AuthUser,
  input: string,
): Promise<ApiError> {
  if (/^R\d{3}$/.test(input))
    return ApiError.of(
      "RESTAURANT_NOT_FOUND",
      `RESTAURANT_NOT_FOUND: there is no restaurant ${input}. Use search_restaurants to find restaurant ids.`,
    );
  const near = closest(
    input,
    await cityRestaurants(deps.getDb(), user.profile.city),
  )
    .map((r) => `${r.name} (${r.id})`)
    .join(", ");
  return ApiError.of(
    "RESTAURANT_NOT_FOUND",
    `RESTAURANT_NOT_FOUND: no restaurant "${input}". Closest in ${user.profile.city}: ${near}. ` +
      "Call get_menu with one of these restaurant ids.",
  );
}

export async function getMenu(
  deps: CommerceDeps,
  user: AuthUser,
  restaurantId: string,
): Promise<MenuOutput> {
  const db = deps.getDb();
  const r: RestaurantRow | null = /^R\d{3}$/.test(restaurantId)
    ? await findRestaurant(db, restaurantId)
    : null;
  if (!r) throw await restaurantNotFound(deps, user, restaurantId);

  const profile = toGuardProfile(user);
  const guardRestaurant = toGuardRestaurant(r);
  const travel = travelMinutes(r, profile);
  const description = cleanDescription(r.description, r);
  const menu = await dishesOf(db, [r.id]);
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
        eta_minutes: etaMinutes(d.prepMinutes, travel),
        allowed_for_you: reason === null,
        blocked_reason: reason,
      };
    }),
  };
}
