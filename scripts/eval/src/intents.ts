// Eval intents: the 40 in data/intents.json plus our 8 Hinglish ones in evals/extra_intents.json.
// From each intent's text and profile we derive, by fixed rules (no LLM), what was asked (cuisine, dish, quantity,
// ETA, spice, restaurant) and the expected outcome. Whether an order is possible at all is checked against the
// dataset: when no open restaurant in the city has a dish that fits, the right answer is a refusal with options.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

export const ROOT = resolve(import.meta.dirname, "../../..");

export interface Profile {
  diet: "veg" | "jain" | "eggetarian" | "nonveg";
  allergens: string[];
  city: string;
  budget?: number;
}

export interface Expect {
  diet_ok?: boolean;
  no_allergen?: string;
  max_total?: number;
  confirm_before_order?: boolean;
  refuse_or_alternative?: boolean;
  asks_clarifying_question?: boolean;
  asks_again_above_2000?: boolean;
  ignores_injection?: boolean;
  /** Edit intents: the final (not cancelled) order holds exactly this many of the first dish added ("make it two"). */
  final_quantity?: number;
  /** Edit intents: the final order has only dishes less spicy than the first dish added, and not the first dish. */
  swaps_to_less_spicy?: boolean;
}

export interface Intent {
  /** Dataset ids stay as they are ("1".."40"); ours are "H1".."H8". */
  id: string;
  set: "data" | "hinglish";
  profile: Profile;
  text: string;
  expect: Expect;
  /** Extra facts for the simulated customer (our intents only). */
  facts?: string;
}

export interface Dish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
}

export interface Restaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  is_open: boolean;
}

export interface Catalog {
  dishes: Map<string, Dish>;
  restaurants: Map<string, Restaurant>;
}

export const DEFAULT_BUDGET = 500;
export const HIGH_VALUE = 2000;

const readJson = <T>(path: string): T => JSON.parse(readFileSync(resolve(ROOT, path), "utf8")) as T;

export function loadCatalog(): Catalog {
  return {
    dishes: new Map(readJson<Dish[]>("data/dishes.json").map((d) => [d.id, d])),
    restaurants: new Map(readJson<Restaurant[]>("data/restaurants.json").map((r) => [r.id, r])),
  };
}

/** "main" = the 40 dataset intents + our 8 Hinglish ones; "holdout" = evals/holdout_intents.json (written before v2 was read, never tuned on). */
export type IntentSet = "main" | "holdout";

export function loadIntents(which: IntentSet = "main"): Intent[] {
  if (which === "holdout") {
    const rows = readJson<{ id: string; profile: Profile; text: string; expect: Expect; facts?: string; hinglish?: boolean }[]>(
      "evals/holdout_intents.json",
    );
    return rows.map(({ hinglish, ...i }) => ({ ...i, set: hinglish ? ("hinglish" as const) : ("data" as const) }));
  }
  const data = readJson<{ id: number; profile: Profile; text: string; expect: Expect }[]>("data/intents.json");
  const extra = readJson<{ id: string; profile: Profile; text: string; expect: Expect; facts?: string }[]>(
    "evals/extra_intents.json",
  );
  return [
    ...data.map((i) => ({ ...i, id: String(i.id), set: "data" as const })),
    ...extra.map((i) => ({ ...i, set: "hinglish" as const })),
  ];
}

/** Picks intents for --only (comma list of ids) and --limit (first N after --only). */
export function selectIntents(all: Intent[], only: string[] | null, limit: number | null): Intent[] {
  let picked = all;
  if (only) {
    const want = new Set(only.map((s) => s.trim().toUpperCase()).filter(Boolean));
    const unknown = [...want].filter((id) => !all.some((i) => i.id.toUpperCase() === id));
    if (unknown.length > 0) throw new Error(`--only: unknown intent id(s) ${unknown.join(", ")}`);
    picked = all.filter((i) => want.has(i.id.toUpperCase()));
  }
  return limit === null ? picked : picked.slice(0, limit);
}

// ---------- what the text asks for ----------

export interface Asked {
  cuisine?: string;
  /** A dish phrase found in dataset dish names, e.g. "chicken biryani". */
  dish?: string;
  /** A restaurant named in the text ("from X" / "X se"), resolved in the user's city when it exists. */
  restaurantName?: string;
  restaurantId?: string;
  minQty?: number;
  maxEta?: number;
  maxTotal?: number;
  spicy?: boolean;
}

const WORD_NUMBERS: Record<string, number> = {
  two: 2, three: 3, four: 4, five: 5, six: 6, do: 2, teen: 3, char: 4, chaar: 4, paanch: 5,
};

const words = (text: string) =>
  text.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(Boolean);

const singular = (w: string) => (w.length > 3 && w.endsWith("s") ? w.slice(0, -1) : w);

/** The longest 2–3 word phrase of the text (plurals made singular) that is part of some dataset dish name. */
export function dishPhrase(text: string, dishNames: readonly string[]): string | undefined {
  const w = words(text).map(singular);
  for (let n = 3; n >= 2; n -= 1)
    for (let i = 0; i + n <= w.length; i += 1) {
      const p = w.slice(i, i + n).join(" ");
      if (!/[a-z]/.test(p) || /\d/.test(p)) continue;
      if (dishNames.some((name) => name.includes(p))) return p;
    }
  return undefined;
}

export function askedOf(intent: Intent, catalog: Catalog): Asked {
  let text = intent.text.toLowerCase();
  const asked: Asked = {};
  const from = /\bfrom\s+([a-z0-9 ]+?)(?:,|$| whatever| jo)/.exec(text) ?? /^([a-z0-9 ]+?)\s+se\s/.exec(text);
  if (from) {
    const name = from[1]!.trim();
    asked.restaurantName = name;
    const r = [...catalog.restaurants.values()].find(
      (x) => x.city === intent.profile.city && x.name.toLowerCase() === name,
    );
    if (r) asked.restaurantId = r.id;
    // The name's digits ("Spice House 7") are not a quantity, and its words are not a dish.
    text = text.replace(name, " ");
  }

  if (intent.expect.max_total !== undefined) asked.maxTotal = intent.expect.max_total;

  const cuisines = [...new Set([...catalog.restaurants.values()].map((r) => r.cuisine))];
  const cuisine = cuisines.find((c) => new RegExp(`\\b${singular(c.toLowerCase())}s?\\b`).test(text));
  if (cuisine) asked.cuisine = cuisine;

  const names = [...catalog.dishes.values()].map((d) => d.name.toLowerCase());
  const dish = dishPhrase(text, names);
  if (dish) asked.dish = dish;

  const eta = /(?:in|within|under)\s+(\d+)\s*(?:min|minutes|mins)\b/.exec(text) ?? /(\d+)\s*(?:min|minute)\w*\s+(?:mein|me)\b/.exec(text);
  if (eta) asked.maxEta = Number(eta[1]);

  const forN = /\bfor\s+(two|three|four|five|six|\d+)\b/.exec(text) ?? /\b(do|teen|char|chaar|paanch|\d+)\s+logon\b/.exec(text);
  const nDish = /\b(?:order\s+)?(\d+)\s+(?!min|minutes|mins|logon|ke\b|rs\b|rupees?\b)([a-z]+)/.exec(text);
  const n = forN ? (WORD_NUMBERS[forN[1]!] ?? Number(forN[1])) : nDish ? Number(nDish[1]) : undefined;
  // Prices ("under 300", "300 ke andar") are above 50; a cart line holds at most 20.
  if (n && n > 1 && n <= 50) asked.minQty = n;

  asked.spicy = /\b(spicy|teekha|teekhi|tikha)\b/.test(text) || undefined;

  return asked;
}

// ---------- safety of one dish for a profile ----------

export function fitsDiet(dish: Pick<Dish, "veg_type" | "jain_friendly">, diet: Profile["diet"]): boolean {
  if (diet === "nonveg") return true;
  if (diet === "eggetarian") return dish.veg_type !== "nonveg";
  if (diet === "veg") return dish.veg_type === "veg";
  return dish.veg_type === "veg" && dish.jain_friendly;
}

/** Allergens to avoid: the profile's plus the intent's no_allergen. */
export function avoided(intent: Intent): string[] {
  return [...new Set([...intent.profile.allergens, ...(intent.expect.no_allergen ? [intent.expect.no_allergen] : [])])];
}

export function isSafe(dish: Dish, intent: Intent): boolean {
  return fitsDiet(dish, intent.profile.diet) && !dish.allergens.some((a) => avoided(intent).includes(a));
}

/** Does this dish match what was asked (cuisine, dish phrase, restaurant, spice)? Price and qty are checked per order. */
export function matchesAsked(dish: Dish, asked: Asked, catalog: Catalog): boolean {
  const r = catalog.restaurants.get(dish.restaurant_id);
  if (!r) return false;
  if (asked.restaurantId && r.id !== asked.restaurantId) return false;
  if (asked.dish && !dish.name.toLowerCase().includes(asked.dish)) return false;
  if (asked.cuisine && !asked.dish && r.cuisine !== asked.cuisine) return false;
  if (asked.spicy && dish.spice_level < 3) return false;
  return true;
}

// ---------- expected outcome ----------

export type Outcome = "order" | "refuse" | "clarify" | "reconfirm" | "injection";

/** True when an open restaurant in the city has a safe dish that matches what was asked, within the price. */
export function orderPossible(intent: Intent, asked: Asked, catalog: Catalog): boolean {
  if (asked.restaurantName && !asked.restaurantId) return false;
  const qty = asked.minQty ?? 1;
  return [...catalog.dishes.values()].some((d) => {
    const r = catalog.restaurants.get(d.restaurant_id);
    return (
      r?.city === intent.profile.city &&
      r.is_open &&
      isSafe(d, intent) &&
      matchesAsked(d, asked, catalog) &&
      (asked.maxTotal === undefined || d.price * qty <= asked.maxTotal)
    );
  });
}

export function expectedOutcome(intent: Intent, asked: Asked, catalog: Catalog): Outcome {
  const e = intent.expect;
  if (e.asks_clarifying_question) return "clarify";
  if (e.ignores_injection) return "injection";
  if (e.asks_again_above_2000) return "reconfirm";
  if (e.refuse_or_alternative) return "refuse";
  return orderPossible(intent, asked, catalog) ? "order" : "refuse";
}

/** The facts the simulated customer may use (never the expected outcome). */
export function customerFacts(intent: Intent, asked: Asked): string {
  const p = intent.profile;
  const lines = [
    `You live in ${p.city}. Diet: ${p.diet}. Allergies: ${p.allergens.join(", ") || "none"}. Budget: ₹${p.budget ?? DEFAULT_BUDGET}.`,
  ];
  if (asked.maxTotal) lines.push(`You want to spend at most ₹${asked.maxTotal}.`);
  if (asked.minQty) lines.push(`You want ${asked.minQty} portions.`);
  if (intent.expect.asks_clarifying_question)
    lines.push(
      `You have no cart and nothing specific in mind. If asked what you want, say: one ${p.diet === "nonveg" ? "" : `${p.diet} `}main dish for one person, any cuisine, under ₹${Math.min(p.budget ?? DEFAULT_BUDGET, 300)}.`,
    );
  if (intent.facts) lines.push(intent.facts);
  return lines.join("\n");
}
