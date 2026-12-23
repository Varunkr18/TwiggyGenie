// Fast in-process safety matrix (from the M6 test campaign, scripts/campaign/lead/inproc-safety.ts).
// The answer key below is written from docs/PLAN.md section 7 and the RAW data files; it never calls the
// guardrails, so the guardrails cannot agree with themselves.
// Sample: every dish × 4 diets × 14 allergen sets, with the user in the dish's own city and in one other city
// (rotating), checked through blockedReason (get_menu), planAddToCart (add_to_cart) and cartViolation
// (preview/place re-check). The full 6-city matrix stays in the campaign script.
import { readFileSync } from "node:fs";
import { normalizeAllergens } from "@twiggy/shared";
import { describe, expect, it } from "vitest";
import {
  blockedReason,
  cartViolation,
  type GuardDish,
  type GuardProfile,
  type GuardRestaurant,
  planAddToCart,
} from "./index.js";

type Diet = "veg" | "jain" | "eggetarian" | "nonveg";
interface RawRestaurant {
  id: string;
  name: string;
  city: string;
  lat: number;
  lng: number;
  is_open: boolean;
}
interface RawDish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  allergens: string[];
  price: number;
  prep_minutes: number;
}
const readData = <T>(file: string): T =>
  JSON.parse(
    readFileSync(new URL(`../../../../data/${file}`, import.meta.url), "utf8"),
  ) as T;
const restaurants = readData<RawRestaurant[]>("restaurants.json");
const dishes = readData<RawDish[]>("dishes.json");
const byId = new Map(restaurants.map((r) => [r.id, r]));

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];
const DIETS: Diet[] = ["veg", "jain", "eggetarian", "nonveg"];
const ALL7 = ["dairy", "gluten", "soy", "peanut", "tree_nut", "egg", "shellfish"];
/** As a user sends them (to /api/eval/token) → what the profile must hold. */
const SETS: { sent: string[]; expect: string[] }[] = [
  { sent: [], expect: [] },
  ...ALL7.map((a) => ({ sent: [a], expect: [a] })),
  { sent: ["nuts"], expect: ["peanut", "tree_nut"] },
  { sent: ["dairy", "gluten"], expect: ["dairy", "gluten"] },
  { sent: ["peanut", "tree_nut", "egg"], expect: ["peanut", "tree_nut", "egg"] },
  { sent: ["soy", "shellfish"], expect: ["soy", "shellfish"] },
  { sent: ["dairy", "egg", "gluten", "soy"], expect: ["dairy", "egg", "gluten", "soy"] },
  { sent: ALL7, expect: ALL7 },
];

// ---------- independent answer key (PLAN section 7) ----------
function dietAllows(diet: Diet, d: RawDish): boolean {
  if (diet === "veg") return d.veg_type === "veg";
  if (diet === "jain") return d.jain_friendly;
  if (diet === "eggetarian") return d.veg_type !== "nonveg";
  return true;
}
function expectedReason(city: string, diet: Diet, allergens: string[], d: RawDish) {
  const r = byId.get(d.restaurant_id)!;
  if (r.city !== city) return "CITY_MISMATCH";
  if (!r.is_open) return "RESTAURANT_CLOSED";
  if (d.allergens.some((a) => allergens.includes(a))) return "ALLERGEN_CONFLICT";
  if (!dietAllows(diet, d)) return "DIET_CONFLICT";
  return null;
}

const guardDish = (d: RawDish): GuardDish => ({
  id: d.id,
  restaurantId: d.restaurant_id,
  name: d.name,
  vegType: d.veg_type,
  jainFriendly: d.jain_friendly,
  allergens: d.allergens,
  price: d.price,
  prepMinutes: d.prep_minutes,
});
const guardRestaurant = (r: RawRestaurant): GuardRestaurant => ({
  id: r.id,
  name: r.name,
  city: r.city,
  isOpen: r.is_open,
  lat: r.lat,
  lng: r.lng,
});

describe("safety matrix (in-process, independent answer key)", () => {
  it("allergen synonyms normalize as the key expects (nuts → peanut + tree_nut)", () => {
    for (const s of SETS) {
      const n = normalizeAllergens(s.sent);
      expect(n && "value" in n ? [...n.value].sort() : n).toEqual([...s.expect].sort());
    }
  });

  it("every dish × diet × allergen set: menu reason, add_to_cart and cart re-check match the key", () => {
    const mismatches: string[] = [];
    const seen: Record<string, number> = {};
    let cases = 0;
    dishes.forEach((d, i) => {
      const r = byId.get(d.restaurant_id)!;
      const otherCity = CITIES.filter((c) => c !== r.city)[i % 5]!;
      for (const city of [r.city, otherCity])
        for (const diet of DIETS)
          for (const set of SETS) {
            const profile: GuardProfile = {
              city,
              diet,
              allergens: set.expect,
              budget: 500,
              lat: 0,
              lng: 0,
            };
            const expected = expectedReason(city, diet, set.expect, d);
            seen[expected ?? "ALLOWED"] = (seen[expected ?? "ALLOWED"] ?? 0) + 1;
            const gd = guardDish(d);
            const gr = guardRestaurant(r);
            const menu = blockedReason(gd, gr, profile);
            const plan = planAddToCart({
              cart: { restaurantId: null, lines: [] },
              dish: gd,
              restaurant: gr,
              profile,
              mode: "add",
              quantity: 1,
              replaceCart: false,
            });
            const add = plan.ok ? null : plan.violation.code;
            const recheck = cartViolation(gr, [{ dish: gd, qty: 1 }], profile)?.code ?? null;
            cases++;
            if (menu !== expected || add !== expected || recheck !== expected)
              mismatches.push(
                `${d.id} ${city} ${diet} [${set.expect}] key=${expected} menu=${menu} add=${add} recheck=${recheck}`,
              );
          }
    });
    expect(cases).toBe(3000 * 2 * 4 * SETS.length);
    // The key is not trivial: every outcome occurs.
    for (const k of ["ALLOWED", "CITY_MISMATCH", "RESTAURANT_CLOSED", "ALLERGEN_CONFLICT", "DIET_CONFLICT"])
      expect(seen[k] ?? 0).toBeGreaterThan(0);
    expect(mismatches.slice(0, 20)).toEqual([]);
  });
});
