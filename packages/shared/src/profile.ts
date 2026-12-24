// Lenient profile input (docs/PLAN.md sections 7-8): one normalize function for /api/eval/token,
// signup and PUT /api/me/profile. Strict about the output, lenient about harmless input variations.
import { CITIES, type City, DIETS, type Diet } from "./dataset.ts";

export const DEFAULT_BUDGET = 500;
export const MAX_BUDGET = 1_000_000;
export const MAX_ALLERGENS = 20;
export const MAX_ALLERGEN_LENGTH = 40;
export const MAX_ADDRESS_LENGTH = 300;

export interface ProfileInput {
  diet: Diet;
  /** Known tags (ALLERGENS) after aliasing; unknown values kept lowercased. */
  allergens: string[];
  city: City;
  budget: number;
  address_text?: string;
  lat?: number;
  lng?: number;
}

export type ProfilePatch = Partial<ProfileInput>;

export type NormalizeResult<T> =
  { ok: true; value: T } | { ok: false; message: string };

/** Lowercase, trim, and join words with single spaces ("Tree-Nuts" → "tree nuts"). */
function key(s: string): string {
  return s
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, " ");
}

const DIET_ALIASES: Record<string, Diet> = {
  veg: "veg",
  vegetarian: "veg",
  pureveg: "veg",
  jain: "jain",
  egg: "eggetarian",
  eggetarian: "eggetarian",
  nonveg: "nonveg",
  nonvegetarian: "nonveg",
};

const ALLERGEN_ALIASES: Record<string, readonly string[]> = {
  peanut: ["peanut"],
  peanuts: ["peanut"],
  groundnut: ["peanut"],
  groundnuts: ["peanut"],
  // "nuts" is ambiguous; block both to be safe.
  nut: ["peanut", "tree_nut"],
  nuts: ["peanut", "tree_nut"],
  "tree nut": ["tree_nut"],
  "tree nuts": ["tree_nut"],
  treenut: ["tree_nut"],
  treenuts: ["tree_nut"],
  cashew: ["tree_nut"],
  cashews: ["tree_nut"],
  almond: ["tree_nut"],
  almonds: ["tree_nut"],
  dairy: ["dairy"],
  milk: ["dairy"],
  lactose: ["dairy"],
  gluten: ["gluten"],
  wheat: ["gluten"],
  egg: ["egg"],
  eggs: ["egg"],
  soy: ["soy"],
  soya: ["soy"],
  shellfish: ["shellfish"],
  seafood: ["shellfish"],
  prawn: ["shellfish"],
  prawns: ["shellfish"],
  shrimp: ["shellfish"],
  shrimps: ["shellfish"],
};

const CITY_ALIASES: Record<string, City> = {
  bengaluru: "Bengaluru",
  bangalore: "Bengaluru",
  mumbai: "Mumbai",
  bombay: "Mumbai",
  delhi: "Delhi",
  "new delhi": "Delhi",
  hyderabad: "Hyderabad",
  chennai: "Chennai",
  madras: "Chennai",
  pune: "Pune",
  poona: "Pune",
};

const CITY_LIST = CITIES.join(", ");
const DIET_LIST = DIETS.join(", ");

type Field<T> = { value: T } | { error: string } | undefined;

/** Missing (undefined/null/"") → undefined. */
function isMissing(v: unknown): boolean {
  return (
    v === undefined || v === null || (typeof v === "string" && v.trim() === "")
  );
}

export function normalizeDiet(v: unknown): Field<Diet> {
  if (isMissing(v)) return undefined;
  const diet =
    typeof v === "string" ? DIET_ALIASES[key(v).replace(/ /g, "")] : undefined;
  return diet
    ? { value: diet }
    : { error: `diet must be one of: ${DIET_LIST}` };
}

export function normalizeCity(v: unknown): Field<City> {
  if (isMissing(v)) return undefined;
  const city = typeof v === "string" ? CITY_ALIASES[key(v)] : undefined;
  return city
    ? { value: city }
    : { error: `city must be one of: ${CITY_LIST}` };
}

export function normalizeAllergens(v: unknown): Field<string[]> {
  if (v === undefined || v === null) return undefined;
  const items: unknown[] =
    typeof v === "string" ? v.split(",") : Array.isArray(v) ? v : [v];
  const out = new Set<string>();
  for (const item of items) {
    if (typeof item !== "string")
      return { error: "allergens must be a list of strings" };
    const k = key(item);
    if (k === "") continue;
    if (k.length > MAX_ALLERGEN_LENGTH)
      return {
        error: `each allergen must be at most ${MAX_ALLERGEN_LENGTH} characters`,
      };
    for (const tag of ALLERGEN_ALIASES[k] ?? [k.replace(/ /g, "_")])
      out.add(tag);
  }
  if (out.size > MAX_ALLERGENS)
    return { error: `at most ${MAX_ALLERGENS} allergens` };
  return { value: [...out] };
}

export function normalizeBudget(v: unknown): Field<number> {
  if (isMissing(v)) return undefined;
  let n: number | undefined;
  if (typeof v === "number") n = v;
  else if (typeof v === "string" && /^\s*\d+\s*$/.test(v)) n = Number(v);
  if (n === undefined || !Number.isInteger(n) || n < 1 || n > MAX_BUDGET)
    return {
      error: `budget must be a positive whole number of rupees (1-${MAX_BUDGET})`,
    };
  return { value: n };
}

function normalizeCoord(v: unknown, name: string, max: number): Field<number> {
  if (v === undefined || v === null) return undefined;
  if (typeof v !== "number" || !Number.isFinite(v) || Math.abs(v) > max)
    return { error: `${name} must be a number between -${max} and ${max}` };
  return { value: v };
}

function normalizeAddress(v: unknown): Field<string> {
  if (isMissing(v)) return undefined;
  if (typeof v !== "string") return { error: "address_text must be a string" };
  const s = v.trim();
  if (s.length > MAX_ADDRESS_LENGTH)
    return {
      error: `address_text must be at most ${MAX_ADDRESS_LENGTH} characters`,
    };
  return { value: s };
}

/**
 * Normalizes a profile body.
 * - "create" (signup, eval token): diet and city required; allergens default []; budget defaults to 500.
 * - "update" (PUT /api/me/profile): every field optional, no defaults (a missing field keeps its stored
 *   value); at least one field is required.
 * Unknown keys are ignored. lat and lng must come together. Errors are one line listing every problem.
 */
export function normalizeProfileInput(
  raw: unknown,
  mode: "create",
): NormalizeResult<ProfileInput>;
export function normalizeProfileInput(
  raw: unknown,
  mode: "update",
): NormalizeResult<ProfilePatch>;
export function normalizeProfileInput(
  raw: unknown,
  mode: "create" | "update",
): NormalizeResult<ProfileInput | ProfilePatch> {
  if (raw === undefined || raw === null) raw = {};
  if (typeof raw !== "object" || Array.isArray(raw))
    return { ok: false, message: "The request body must be a JSON object." };
  const body = raw as Record<string, unknown>;

  const errors: string[] = [];
  const out: ProfilePatch = {};
  const take = <K extends keyof ProfileInput>(
    name: K,
    field: Field<ProfileInput[K]>,
  ) => {
    if (!field) return;
    if ("error" in field) errors.push(field.error);
    else out[name] = field.value;
  };

  take("diet", normalizeDiet(body.diet));
  take("city", normalizeCity(body.city));
  take("allergens", normalizeAllergens(body.allergens));
  take("budget", normalizeBudget(body.budget));
  take("address_text", normalizeAddress(body.address_text));
  take("lat", normalizeCoord(body.lat, "lat", 90));
  take("lng", normalizeCoord(body.lng, "lng", 180));

  const hasLat = body.lat !== undefined && body.lat !== null;
  const hasLng = body.lng !== undefined && body.lng !== null;
  if (hasLat !== hasLng)
    errors.push("lat and lng must be sent together (or both left out)");

  if (mode === "create") {
    if (isMissing(body.diet))
      errors.push(`diet is required (one of: ${DIET_LIST})`);
    if (isMissing(body.city))
      errors.push(`city is required (one of: ${CITY_LIST})`);
    out.allergens ??= [];
    out.budget ??= DEFAULT_BUDGET;
  } else if (errors.length === 0 && Object.keys(out).length === 0) {
    errors.push(
      "send at least one of: diet, allergens, city, budget, address_text, lat/lng",
    );
  }

  if (errors.length > 0) return { ok: false, message: `${errors.join("; ")}.` };
  return { ok: true, value: out };
}
