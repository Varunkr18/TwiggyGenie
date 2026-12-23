// Diet and allergen rules (docs/PLAN.md section 7).
import type { BlockedReason } from "@twiggy/shared";
import {
  type GuardDish,
  type GuardProfile,
  type GuardRestaurant,
  type Violation,
  violation,
} from "./types.js";

const DIET_ALLOWS: Record<GuardProfile["diet"], (d: GuardDish) => boolean> = {
  veg: (d) => d.vegType === "veg",
  jain: (d) => d.jainFriendly,
  eggetarian: (d) => d.vegType === "veg" || d.vegType === "egg",
  nonveg: () => true,
};

/** Allergens on the dish that the user is allergic to. */
export function allergenConflicts(
  dish: GuardDish,
  profile: GuardProfile,
): string[] {
  const mine = new Set(profile.allergens);
  return dish.allergens.filter((a) => mine.has(a));
}

/** Why this dish is unsafe for the user (allergens first), or null. */
export function dishViolation(
  dish: GuardDish,
  profile: GuardProfile,
): Violation | null {
  const conflicts = allergenConflicts(dish, profile);
  if (conflicts.length > 0) {
    const list = conflicts.join(", ");
    return violation(
      "ALLERGEN_CONFLICT",
      `${dish.id} ${dish.name} contains ${list} and the user is allergic to ${list}. ` +
        "Choose a different dish; search_restaurants already hides unsafe dishes.",
    );
  }
  if (!DIET_ALLOWS[profile.diet](dish)) {
    const what =
      profile.diet === "jain" ? "is not jain-friendly" : `is ${dish.vegType}`;
    return violation(
      "DIET_CONFLICT",
      `${dish.id} ${dish.name} ${what} and the user's diet is ${profile.diet}. ` +
        "Choose a dish that fits the diet; search_restaurants already hides unsafe dishes.",
    );
  }
  return null;
}

/** Whether the user can order from this restaurant at all (city first, then open). */
export function restaurantViolation(
  restaurant: GuardRestaurant,
  profile: GuardProfile,
): Violation | null {
  if (restaurant.city !== profile.city)
    return violation(
      "CITY_MISMATCH",
      `${restaurant.id} ${restaurant.name} is in ${restaurant.city} but the user's delivery city is ` +
        `${profile.city}. Choose a restaurant in ${profile.city} (search_restaurants only shows those).`,
    );
  if (!restaurant.isOpen)
    return violation(
      "RESTAURANT_CLOSED",
      `${restaurant.id} ${restaurant.name} is closed and is not taking orders. Choose another restaurant.`,
    );
  return null;
}

/** The menu's blocked_reason for a dish: restaurant problems first, then the dish's own. */
export function blockedReason(
  dish: GuardDish,
  restaurant: GuardRestaurant,
  profile: GuardProfile,
): BlockedReason | null {
  const v =
    restaurantViolation(restaurant, profile) ?? dishViolation(dish, profile);
  return v ? (v.code as BlockedReason) : null;
}
