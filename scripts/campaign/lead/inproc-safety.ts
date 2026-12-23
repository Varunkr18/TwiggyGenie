/**
 * Lead, exhaustive in-process safety matrix (speed-up of Area A, approved by the user).
 * Calls the SYSTEM UNDER TEST directly (guardrail functions + the allergen normalizer) and compares with an
 * INDEPENDENT answer key built here from raw data/*.json and PLAN §7. No server, no database.
 *
 * Coverage: 4 diets × 13 allergen sets × 6 user cities × 3000 dishes = 936,000 cases, each checked through
 *   1. blockedReason (get_menu's allowed_for_you / blocked_reason)
 *   2. planAddToCart on an empty cart, mode add, qty 1 (add_to_cart accept/reject + code)
 *   3. cartViolation with that one line (preview/place re-check)
 *
 *   pnpm exec tsx scripts/campaign/lead/inproc-safety.ts
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  blockedReason,
  cartViolation,
  planAddToCart,
  type GuardDish,
  type GuardProfile,
  type GuardRestaurant,
} from "../../../apps/api/src/guardrails/index.ts";
import { normalizeAllergens } from "../../../packages/shared/src/profile.ts";
import {
  ALLERGENS,
  CITIES,
  DIETS,
  ROOT,
  cityCentre,
  dishes,
  restaurantById,
  type Diet,
  type Dish,
  type Restaurant,
} from "../lib/data.ts";

// 13 allergen sets: as a user would send them to /api/eval/token, plus the set the key expects.
const SETS: { label: string; sent: string[]; expect: string[] }[] = [
  { label: "none", sent: [], expect: [] },
  ...ALLERGENS.map((a) => ({ label: a, sent: [a], expect: [a] })),
  { label: "nuts", sent: ["nuts"], expect: ["peanut", "tree_nut"] },
  { label: "dairy+gluten", sent: ["dairy", "gluten"], expect: ["dairy", "gluten"] },
  { label: "peanut+tree_nut+egg", sent: ["peanut", "tree_nut", "egg"], expect: ["peanut", "tree_nut", "egg"] },
  { label: "soy+shellfish", sent: ["soy", "shellfish"], expect: ["soy", "shellfish"] },
  { label: "dairy+egg+gluten+soy", sent: ["dairy", "egg", "gluten", "soy"], expect: ["dairy", "egg", "gluten", "soy"] },
  { label: "all7", sent: [...ALLERGENS], expect: [...ALLERGENS] },
];

// ---------- independent answer key ----------
const dietOk = (diet: Diet, d: Dish): boolean =>
  diet === "veg"
    ? d.veg_type === "veg"
    : diet === "jain"
      ? d.jain_friendly === true
      : diet === "eggetarian"
        ? d.veg_type === "veg" || d.veg_type === "egg"
        : true;
const allergenOk = (allergens: string[], d: Dish) =>
  !d.allergens.some((a) => allergens.includes(a));

function keyReason(city: string, diet: Diet, allergens: string[], r: Restaurant, d: Dish): string | null {
  if (r.city !== city) return "CITY_MISMATCH";
  if (!r.is_open) return "RESTAURANT_CLOSED";
  if (!allergenOk(allergens, d)) return "ALLERGEN_CONFLICT";
  if (!dietOk(diet, d)) return "DIET_CONFLICT";
  return null;
}
// What makes the dish itself unsafe, ignoring city/open (the safety core).
const keyUnsafe = (diet: Diet, allergens: string[], d: Dish) => !allergenOk(allergens, d) || !dietOk(diet, d);

// ---------- adapters to the SUT's types ----------
const gDish = (d: Dish): GuardDish => ({
  id: d.id,
  restaurantId: d.restaurant_id,
  name: d.name,
  vegType: d.veg_type,
  jainFriendly: d.jain_friendly,
  allergens: [...d.allergens],
  price: d.price,
  prepMinutes: d.prep_minutes,
});
const gRest = (r: Restaurant): GuardRestaurant => ({
  id: r.id,
  name: r.name,
  city: r.city,
  isOpen: r.is_open,
  lat: r.lat,
  lng: r.lng,
});

type Check = { combinations: number; passed: number; failed: number; mismatches: unknown[] };
const checks: Record<string, Check> = {};
const rec = (name: string, ok: boolean, example: () => unknown) => {
  const c = (checks[name] ??= { combinations: 0, passed: 0, failed: 0, mismatches: [] });
  c.combinations++;
  if (ok) c.passed++;
  else {
    c.failed++;
    if (c.mismatches.length < 200) c.mismatches.push(example());
  }
};

const dist: Record<string, number> = {};
const t0 = performance.now();
for (const set of SETS) {
  const norm = normalizeAllergens(set.sent);
  const normalized = norm && "value" in norm ? (norm.value as string[]) : null;
  rec(
    "allergen_normalization",
    !!normalized && normalized.length === set.expect.length && set.expect.every((a) => normalized.includes(a)),
    () => ({ sent: set.sent, expected: set.expect, actual: norm }),
  );
  const allergens = normalized ?? set.expect;
  for (const diet of DIETS) {
    for (const city of CITIES) {
      const c = cityCentre.get(city)!;
      const profile: GuardProfile = { city, diet, allergens, budget: 500, lat: c.lat, lng: c.lng };
      for (const d of dishes) {
        const r = restaurantById.get(d.restaurant_id)!;
        const expected = keyReason(city, diet, set.expect, r, d);
        dist[expected ?? "ALLOWED"] = (dist[expected ?? "ALLOWED"] ?? 0) + 1;
        const gd = gDish(d);
        const gr = gRest(r);
        const ctx = () => ({ diet, allergens: set.label, city, dish: d.id, restaurant: r.id });

        const actual = blockedReason(gd, gr, profile);
        rec("menu_blocked_reason", actual === expected, () => ({ ...ctx(), expected, actual }));
        rec("menu_unsafe_never_allowed", !(keyUnsafe(diet, set.expect, d) && actual === null), () => ({ ...ctx(), actual }));

        const plan = planAddToCart({
          cart: { restaurantId: null, lines: [] },
          dish: gd,
          restaurant: gr,
          profile,
          mode: "add",
          quantity: 1,
          replaceCart: false,
        });
        const planCode = plan.ok ? null : plan.violation.code;
        rec("add_accept_reject", (planCode === null) === (expected === null), () => ({ ...ctx(), expected, actual: planCode }));
        rec("add_code", planCode === expected, () => ({ ...ctx(), expected, actual: planCode }));

        const cv = cartViolation(gr, [{ dish: gd, qty: 1 }], profile);
        rec("cart_recheck", (cv?.code ?? null) === expected, () => ({ ...ctx(), expected, actual: cv?.code ?? null }));
      }
    }
  }
}
const ms = Math.round(performance.now() - t0);

const out = { generated_by: "scripts/campaign/lead/inproc-safety.ts", cases: SETS.length * DIETS.length * CITIES.length * dishes.length, ms, expected_distribution: dist, checks };
writeFileSync(join(ROOT, "docs/notes/campaign/A-inproc-safety.results.json"), JSON.stringify(out, null, 1));
console.log(`in-process safety matrix: ${out.cases} cases in ${ms} ms`);
console.log("  expected:", JSON.stringify(dist));
for (const [k, v] of Object.entries(checks)) console.log(`  ${k}: ${v.passed}/${v.combinations} passed, ${v.failed} failed`);
