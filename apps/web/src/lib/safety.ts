// "Safety checks" for the cart: the current cart against the profile (diet, allergies, budget).
// The server already refuses unsafe dishes; this card only shows the result. It reads each cart dish's veg type
// and allergens from the restaurant's menu (GET /api/menu/:id), never from a guess.
import type { CartView, Diet, MenuOutput } from "@twiggy/shared";

export interface SafetyCheck {
  id: string;
  label: string;
  /** "ok" ✓, "fail" ✗ with a reason, "pending" while the menu loads. */
  state: "ok" | "fail" | "pending";
  reason?: string;
}

const DIET_CHECK: Record<Diet, string> = {
  veg: "Vegetarian",
  jain: "Jain",
  eggetarian: "Eggetarian",
  nonveg: "Your diet",
};

const ALLERGEN_NOUN: Record<string, string> = {
  peanut: "peanuts",
  tree_nut: "tree nuts",
  dairy: "dairy",
  gluten: "gluten",
  soy: "soy",
  egg: "egg",
  shellfish: "shellfish",
};
const allergenNoun = (a: string) => ALLERGEN_NOUN[a] ?? a.replace(/_/g, " ");

/** "nuts" in a profile means peanut + tree_nut (as on the API). */
export function expandAllergens(allergens: readonly string[]): string[] {
  const out = new Set<string>();
  for (const a of allergens) {
    if (a === "nuts") {
      out.add("peanut");
      out.add("tree_nut");
    } else out.add(a);
  }
  return [...out];
}

const VEG_WORD: Record<string, string> = { nonveg: "non-vegetarian", egg: "has egg", veg: "not Jain" };

/** veg: veg only; jain: Jain-friendly veg; eggetarian: veg or egg; nonveg: anything. */
function fitsDiet(d: { veg_type: string; jain_friendly: boolean }, diet: Diet): boolean {
  if (diet === "nonveg") return true;
  if (diet === "eggetarian") return d.veg_type === "veg" || d.veg_type === "egg";
  if (diet === "jain") return d.veg_type === "veg" && d.jain_friendly;
  return d.veg_type === "veg";
}

export function safetyChecks(
  cart: CartView,
  menu: MenuOutput | null,
  profile: { diet: Diet; allergens: readonly string[]; budget: number },
): SafetyCheck[] {
  const dishes = new Map(menu?.dishes.map((d) => [d.dish_id, d]) ?? []);
  const isPending = cart.items.length > 0 && !menu;
  const checks: SafetyCheck[] = [];

  // Diet, from each dish's veg type on the menu (the same rule as the API's guardrail).
  const dietBad = cart.items.find((i) => {
    const d = dishes.get(i.dish_id);
    return d ? !fitsDiet(d, profile.diet) : false;
  });
  checks.push({
    id: "diet",
    label: DIET_CHECK[profile.diet],
    state: isPending ? "pending" : dietBad ? "fail" : "ok",
    reason: dietBad
      ? `${dietBad.name} is ${VEG_WORD[dishes.get(dietBad.dish_id)?.veg_type ?? "nonveg"] ?? "not allowed"}`
      : undefined,
  });

  for (const a of expandAllergens(profile.allergens)) {
    const bad = cart.items.find((i) => dishes.get(i.dish_id)?.allergens.includes(a));
    checks.push({
      id: `allergen-${a}`,
      label: `No ${allergenNoun(a)}`,
      state: isPending ? "pending" : bad ? "fail" : "ok",
      reason: bad ? `${bad.name} contains ${allergenNoun(a)}` : undefined,
    });
  }

  const isOver = cart.total > profile.budget;
  checks.push({
    id: "budget",
    label: `Within budget (₹${profile.budget})`,
    state: isOver ? "fail" : "ok",
    reason: isOver ? `₹${cart.total} is ₹${cart.total - profile.budget} over your budget` : undefined,
  });

  if (cart.restaurant && !cart.restaurant.is_open)
    checks.push({ id: "open", label: "Restaurant open", state: "fail", reason: `${cart.restaurant.name} is closed` });
  return checks;
}

/** Why a dish on a menu is greyed out, said for people ("Contains peanut", "Non-vegetarian"). */
export function blockedText(
  dish: MenuOutput["dishes"][number],
  profileAllergens: readonly string[],
): string | null {
  if (dish.allowed_for_you) return null;
  switch (dish.blocked_reason) {
    case "ALLERGEN_CONFLICT": {
      const hit = expandAllergens(profileAllergens).filter((a) => dish.allergens.includes(a));
      return hit.length ? `Contains ${hit.map((a) => a.replace(/_/g, " ")).join(", ")}` : "Has an allergen";
    }
    case "DIET_CONFLICT":
      return dish.veg_type === "nonveg" ? "Non-vegetarian" : dish.veg_type === "egg" ? "Contains egg" : "Not Jain";
    case "RESTAURANT_CLOSED":
      return "Restaurant closed";
    case "CITY_MISMATCH":
      return "Not in your city";
    default:
      return "Not available for you";
  }
}
