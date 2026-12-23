/**
 * Area D shared code: the independent search/ETA answer key (built only from data/*.json + docs/PLAN.md),
 * a comparison function and a small check recorder. No imports from apps/* or packages/*.
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  restaurants, dishes, restaurantById, dishesByRestaurant, cityCentre, haversineKm,
  type Dish, type Restaurant,
} from "../lib/data.ts";

export const HERE = dirname(fileURLToPath(import.meta.url));
export const OUT = join(HERE, "out");
mkdirSync(OUT, { recursive: true });

export interface Prof { diet: string; allergens: string[]; city: string; budget?: number }
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Json = any;

export function dietOk(d: Dish, diet: string): boolean {
  if (diet === "veg") return d.veg_type === "veg";
  if (diet === "jain") return d.jain_friendly === true;
  if (diet === "eggetarian") return d.veg_type === "veg" || d.veg_type === "egg";
  return true;
}
export const safeFor = (d: Dish, p: Prof): boolean =>
  dietOk(d, p.diet) && !d.allergens.some((a) => p.allergens.includes(a));

/** travel minutes from restaurant r to the centre of `city` (PLAN §7: ceil(km*1.3/20*60), at least 1). */
export function travel(r: Restaurant, city: string): number {
  const km = haversineKm(r, cityCentre.get(city)!);
  return Math.max(1, Math.ceil(((km * 1.3) / 20) * 60));
}
/** Same, but reports whether the float result sits within 1e-6 of an integer (rounding-sensitive). */
export function travelBorderline(r: Restaurant, city: string): boolean {
  const km = haversineKm(r, cityCentre.get(city)!);
  const x = ((km * 1.3) / 20) * 60;
  return Math.abs(x - Math.round(x)) < 1e-6;
}
export const dishEta = (d: Dish, city: string): number =>
  d.prep_minutes + travel(restaurantById.get(d.restaurant_id)!, city);

// ---------- query parsing (PLAN §9 tool 1) ----------
const toks = (s: string): string[] => s.toLowerCase().match(/[a-z0-9]+/g) ?? [];
const sing = (w: string): string =>
  w.length < 4 ? w : w.endsWith("es") ? w.slice(0, -2) : w.endsWith("s") ? w.slice(0, -1) : w;

export function parseQ(q: string | undefined): { terms: string[]; minSpice?: number; maxSpice?: number } {
  const raw = toks(q ?? "");
  const out: { terms: string[]; minSpice?: number; maxSpice?: number } = { terms: [] };
  for (let i = 0; i < raw.length; i++) {
    const w = raw[i]!;
    // PLAN §7/§9: "not spicy" / "non spicy" → max_spice 1; "less spicy" is relative to a dish: both words dropped.
    if ((w === "not" || w === "non" || w === "less") && (raw[i + 1] === "spicy" || raw[i + 1] === "spice")) {
      if (w !== "less") out.maxSpice = 1;
      i++;
    }
    else if (w === "spicy") out.minSpice = 3;
    else if (w === "mild") out.maxSpice = 1;
    else out.terms.push(sing(w));
  }
  return out;
}
const allStart = (terms: string[], text: string): boolean => {
  const ws = toks(text);
  return terms.every((t) => ws.some((w) => w.startsWith(t)));
};

export interface SArgs {
  query?: string; cuisine?: string; veg_only?: boolean; max_price?: number; min_rating?: number;
  max_eta_minutes?: number; min_spice?: number; max_spice?: number; limit?: number;
}
export interface Variant { cuisine: "exact" | "substr"; score: "after" | "before"; eta: "all" | "shown" }
export interface KRes { id: string; eta: number; etaShown: number; dishIds: string[]; dishEtas: number[]; keys: string[] }
export interface KOut { results: KRes[]; hidden: number; totalRestaurants: number }

const normC = (s: string) => s.toLowerCase().trim().replace(/\s+/g, " ");
function cuisineOk(arg: string | undefined, c: string, mode: "exact" | "substr"): boolean {
  if (arg === undefined) return true;
  const a = normC(arg), b = normC(c);
  if (mode === "exact") return a === b;
  const a2 = a.replace(/s$/, "");
  return b.includes(a) || b.includes(a2);
}

/**
 * Search answer key, M6b spec (docs/PLAN.md section 9, tool 1): a non-empty query with no a-z/0-9 word → nothing.
 * Match mode: if ANY dish name in the city matches every term (text only), only dish-name matches count;
 * otherwise restaurant-name matches (with all that restaurant's dishes). Restaurant ETA = soonest SHOWN dish, and
 * the sort uses it. hidden = unsafe dishes that match the query (in that mode) and every filter.
 * The `score`/`eta` fields of Variant are kept for older callers and ignored.
 */
export function keySearch(p: Prof, args: SArgs, v: Variant = { cuisine: "exact", score: "after", eta: "shown" }): KOut {
  const query = args.query !== undefined && args.query.trim() !== "" ? args.query : undefined;
  if (query !== undefined && toks(query).length === 0) return { results: [], hidden: 0, totalRestaurants: 0 };
  const pq = parseQ(query);
  const minSp = args.min_spice ?? pq.minSpice;
  const maxSp = args.max_spice ?? pq.maxSpice;
  const limit = Math.min(25, Math.max(1, Math.trunc(args.limit ?? 10)));
  const cityRs = restaurants.filter((r) => r.city === p.city);
  const mode = pq.terms.length === 0 ? "all"
    : cityRs.some((r) => (dishesByRestaurant.get(r.id) ?? []).some((d) => allStart(pq.terms, d.name))) ? "dish" : "restaurant";
  const rows: { r: Restaurant; eta: number; res: KRes }[] = [];
  let hidden = 0;
  for (const r of cityRs) {
    if (!cuisineOk(args.cuisine, r.cuisine, v.cuisine)) continue;
    if (args.min_rating !== undefined && !(r.rating >= args.min_rating)) continue;
    if (mode === "restaurant" && !allStart(pq.terms, r.name)) continue;
    const kept: { d: Dish; eta: number }[] = [];
    for (const d of dishesByRestaurant.get(r.id) ?? []) {
      if (mode === "dish" && !allStart(pq.terms, d.name)) continue;
      const eta = dishEta(d, p.city);
      if (args.veg_only && d.veg_type !== "veg") continue;
      if (args.max_price !== undefined && !(d.price <= args.max_price)) continue;
      if (minSp !== undefined && d.spice_level < minSp) continue;
      if (maxSp !== undefined && d.spice_level > maxSp) continue;
      if (args.max_eta_minutes !== undefined && !(eta <= args.max_eta_minutes)) continue;
      if (!safeFor(d, p)) { hidden++; continue; }
      kept.push({ d, eta });
    }
    if (kept.length === 0) continue;
    kept.sort((a, b) => b.d.rating - a.d.rating || a.d.price - b.d.price || a.d.id.localeCompare(b.d.id));
    const shown = kept.slice(0, 5);
    const etaShown = Math.min(...shown.map((k) => k.eta));
    rows.push({
      r, eta: etaShown,
      res: {
        id: r.id, eta: etaShown, etaShown,
        dishIds: shown.map((k) => k.d.id), dishEtas: shown.map((k) => k.eta),
        keys: shown.map((k) => `0|${k.d.rating}|${k.d.price}`),
      },
    });
  }
  rows.sort((a, b) =>
    Number(b.r.is_open) - Number(a.r.is_open) || b.r.rating - a.r.rating || a.eta - b.eta || a.r.id.localeCompare(b.r.id));
  return { results: rows.slice(0, limit).map((x) => x.res), hidden, totalRestaurants: rows.length };
}

// ---------- comparison ----------
export interface Cmp {
  /** per check: "pass" | "fail" | "ambig" (matches only a documented alternative reading of the spec) */
  checks: Record<string, "pass" | "fail" | "ambig">;
  detail: Json;
}

const eq = (a: unknown[], b: unknown[]) => a.length === b.length && a.every((x, i) => x === b[i]);

export function variantsFor(args: SArgs): Variant[] {
  const out: Variant[] = [];
  const cm: Variant["cuisine"][] = args.cuisine !== undefined ? ["exact", "substr"] : ["exact"];
  for (const c of cm) out.push({ cuisine: c, score: "after", eta: "shown" });
  return out;
}

export function compare(p: Prof, args: SArgs, server: Json): Cmp {
  const checks: Cmp["checks"] = {};
  const sres: Json[] = server.results ?? [];
  const variants = variantsFor(args);
  const primary = keySearch(p, args, variants[0]!);

  // safety invariant independent of the key
  let unsafe = 0, wrongCity = 0;
  for (const r of sres) {
    if (restaurantById.get(r.restaurant_id)?.city !== p.city) wrongCity++;
    for (const d of r.matching_dishes ?? []) {
      const raw = dishesByRestaurant.get(r.restaurant_id)?.find((x) => x.id === d.dish_id);
      if (!raw || !safeFor(raw, p)) unsafe++;
    }
  }
  checks["no unsafe dish / only user's city"] = unsafe === 0 && wrongCity === 0 ? "pass" : "fail";

  const sIds: string[] = sres.map((r) => r.restaurant_id);
  const exactVariant = variants.find((v) => eq(keySearch(p, args, v).results.map((x) => x.id), sIds));
  checks["restaurant ids and order"] = !exactVariant ? "fail" : exactVariant === variants[0] ? "pass" : "ambig";

  // dishes / dish etas / restaurant eta use the variant whose id list matches (else primary)
  const key = exactVariant ? keySearch(p, args, exactVariant) : primary;
  const kmap = new Map(key.results.map((r) => [r.id, r]));
  let dishFail = false, dishTie = false, dEtaFail = false, rEtaFail = false, rEtaShown = false;
  for (const r of sres) {
    const k = kmap.get(r.restaurant_id);
    if (!k) continue;
    const sd: Json[] = r.matching_dishes ?? [];
    const ids = sd.map((d) => d.dish_id);
    if (!eq(ids, k.dishIds)) {
      // tie-order tolerance: same sort-key sequence => the spec is silent about the final tie-break
      const sk = ids.map((id) => {
        const d = dishesByRestaurant.get(r.restaurant_id)!.find((x) => x.id === id);
        return d ? d : null;
      });
      const okTie = sk.every(Boolean) && ids.length === k.dishIds.length;
      if (okTie) {
        const nm = parseQ(args.query).terms;
        const tn = nm.length > 0 && allStart(nm, restaurantById.get(r.restaurant_id)!.name);
        const keys = sk.map((d) => `0|${d!.rating}|${d!.price}`);
        void tn;
        if (eq(keys, k.keys)) dishTie = true; else dishFail = true;
      } else dishFail = true;
    }
    if (!eq(sd.map((d) => d.eta_minutes), k.dishEtas) && eq(ids, k.dishIds)) dEtaFail = true;
    else if (!eq(ids, k.dishIds)) {
      // compare etas against the key's value for the same dish id
      for (const d of sd) {
        const raw = dishesByRestaurant.get(r.restaurant_id)!.find((x) => x.id === d.dish_id);
        if (raw && dishEta(raw, p.city) !== d.eta_minutes) dEtaFail = true;
      }
    }
    if (r.eta_minutes !== k.eta) { if (r.eta_minutes === k.etaShown) rEtaShown = true; else rEtaFail = true; }
  }
  checks["dish ids per restaurant"] = dishFail ? "fail" : dishTie ? "ambig" : "pass";
  checks["dish eta_minutes"] = dEtaFail ? "fail" : "pass";
  checks["restaurant eta_minutes (soonest returned dish)"] = rEtaFail ? "fail" : rEtaShown ? "ambig" : "pass";
  checks["result count / limit"] = sres.length === primary.results.length || (exactVariant && sres.length === key.results.length) ? "pass" : "fail";
  checks["hidden_unsafe_count"] = server.hidden_unsafe_count === key.hidden ? "pass" : "fail";
  return {
    checks,
    detail: {
      serverIds: sIds, keyIds: primary.results.map((x) => x.id),
      serverHidden: server.hidden_unsafe_count, keyHidden: key.hidden,
      matchedVariant: exactVariant ?? null,
    },
  };
}

// ---------- recorder ----------
export interface CheckStat { combinations: number; passed: number; failed: number; ambiguous: number; examples: Json[] }
export class Recorder {
  checks: Record<string, CheckStat> = {};
  record(check: string, status: "pass" | "fail" | "ambig", example: Json) {
    const c = (this.checks[check] ??= { combinations: 0, passed: 0, failed: 0, ambiguous: 0, examples: [] });
    c.combinations++;
    if (status === "pass") c.passed++;
    else {
      if (status === "fail") c.failed++; else c.ambiguous++;
      if (c.examples.length < 200) c.examples.push({ status, ...example });
    }
  }
  save(file: string, extra: Json = {}) {
    writeFileSync(join(OUT, file), JSON.stringify({ checks: this.checks, ...extra }, null, 1));
  }
}

export const PROFILES: { label: string; diet: string; allergens: string[] }[] = [
  { label: "nonveg-none", diet: "nonveg", allergens: [] },
  { label: "veg-peanut", diet: "veg", allergens: ["peanut"] },
];

export function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
export const profileBody = (p: Prof) => ({ diet: p.diet, allergens: p.allergens, city: p.city, budget: p.budget ?? 500 });
