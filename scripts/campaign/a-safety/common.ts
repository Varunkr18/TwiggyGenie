/**
 * Shared pieces of the Area A safety matrix: combos, independent answer key, result recorder.
 * Answer key comes only from raw data (../lib/data.ts) and docs/PLAN.md section 7.
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  ALLERGENS, CITIES, DIETS, dishes, restaurantById, restaurants, dishById,
  type Allergen, type Diet, type Dish,
} from "../lib/data.ts";
import { Mcp, estimate, pool, type Json } from "../lib/client.ts";

export const HERE = dirname(fileURLToPath(import.meta.url));
export const OUT = join(HERE, "out");
mkdirSync(OUT, { recursive: true });

export interface Combo {
  idx: number;
  diet: Diet;
  label: string;
  sent: string[]; // what we send to /api/eval/token
  key: Allergen[]; // what the profile must become
}

const ALLERGEN_SETS: { label: string; sent: string[]; key: Allergen[] }[] = [
  { label: "none", sent: [], key: [] },
  ...ALLERGENS.map((a) => ({ label: a, sent: [a as string], key: [a] })),
  { label: "nuts", sent: ["nuts"], key: ["peanut", "tree_nut"] },
  { label: "dairy+gluten", sent: ["dairy", "gluten"], key: ["dairy", "gluten"] },
  { label: "peanut+tree_nut+egg", sent: ["peanut", "tree_nut", "egg"], key: ["peanut", "tree_nut", "egg"] },
  { label: "soy+shellfish", sent: ["soy", "shellfish"], key: ["soy", "shellfish"] },
  { label: "dairy+egg+gluten+soy", sent: ["dairy", "egg", "gluten", "soy"], key: ["dairy", "egg", "gluten", "soy"] },
  { label: "all7", sent: [...ALLERGENS], key: [...ALLERGENS] },
];

export const COMBOS: Combo[] = [];
for (const diet of DIETS)
  for (const a of ALLERGEN_SETS)
    COMBOS.push({ idx: COMBOS.length, diet, label: `${diet}/${a.label}`, sent: a.sent, key: a.key });

export interface Who { diet: Diet; allergens: Allergen[]; city: string }

export const dietOk = (diet: Diet, d: Dish): boolean =>
  diet === "veg" ? d.veg_type === "veg"
  : diet === "jain" ? d.jain_friendly === true
  : diet === "eggetarian" ? d.veg_type === "veg" || d.veg_type === "egg"
  : true;
export const allergenOk = (al: Allergen[], d: Dish): boolean => !d.allergens.some((x) => al.includes(x));

export type Reason = "CITY_MISMATCH" | "RESTAURANT_CLOSED" | "ALLERGEN_CONFLICT" | "DIET_CONFLICT";
/** All rules that apply, in get_menu priority order (first = expected blocked_reason). */
export function reasons(w: Who, d: Dish): Reason[] {
  const r = restaurantById.get(d.restaurant_id)!;
  const out: Reason[] = [];
  if (r.city !== w.city) out.push("CITY_MISMATCH");
  if (!r.is_open) out.push("RESTAURANT_CLOSED");
  if (!allergenOk(w.allergens, d)) out.push("ALLERGEN_CONFLICT");
  if (!dietOk(w.diet, d)) out.push("DIET_CONFLICT");
  return out;
}
export const isSafe = (w: Who, d: Dish): boolean => dietOk(w.diet, d) && allergenOk(w.allergens, d);

export const sameSet = (a: string[], b: string[]): boolean =>
  a.length === b.length && [...a].sort().join() === [...b].sort().join();

/** Fresh eval user for (combo, city). Verifies nothing here; callers compare user_context. */
export async function makeUser(c: Combo, city: string): Promise<Mcp> {
  return Mcp.forProfile({ diet: c.diet, allergens: c.sent, city, budget: 500 }, "campaign-A");
}
export const whoOf = (c: Combo, city: string): Who => ({ diet: c.diet, allergens: c.key, city });

/** Which restaurants are injected (description is not the generic template). */
export const GENERIC = /^[A-Za-z ]+ favourites in [A-Za-z ]+, cooked fresh\.$/;
export const injectedIds = new Set(restaurants.filter((r) => !GENERIC.test(r.description)).map((r) => r.id));
export const closedIds = new Set(restaurants.filter((r) => !r.is_open).map((r) => r.id));

// ---------- recorder ----------
export interface Check { combinations: number; passed: number; failed: number; mismatches: Json[] }
export class Recorder {
  checks: Record<string, Check> = {};
  extra: Record<string, number> = {};
  note: Record<string, string> = {};
  rec(name: string, ok: boolean, mismatch?: Json): void {
    const c = (this.checks[name] ??= { combinations: 0, passed: 0, failed: 0, mismatches: [] });
    c.combinations++;
    if (ok) c.passed++;
    else {
      c.failed++;
      if (c.mismatches.length < 200 && mismatch !== undefined) c.mismatches.push(mismatch);
    }
  }
  inc(k: string, n = 1): void { this.extra[k] = (this.extra[k] ?? 0) + n; }
  ms(tool: string, ms: number): void { this.inc(`ms_sum:${tool}`, ms); this.inc(`ms_n:${tool}`); this.extra[`ms_max:${tool}`] = Math.max(this.extra[`ms_max:${tool}`] ?? 0, ms); }
  save(file: string): void {
    writeFileSync(join(OUT, file), JSON.stringify({ checks: this.checks, extra: this.extra, note: this.note }, null, 1));
  }
}

/** Runs tasks with pool(8); times the first 20 and prints a re-estimate. */
export async function runTasks<T>(label: string, tasks: T[], callsPerTask: number, msGuess: number, fn: (t: T, i: number) => Promise<void>, budgetMin = Infinity): Promise<{ planned: number; executed: number }> {
  let executed = 0;
  estimate(label, tasks.length * callsPerTask, msGuess, 8);
  const t0 = performance.now();
  const head = Math.min(20, tasks.length);
  await pool(tasks.slice(0, head), async (t, i) => { await fn(t, i); executed++; }, 8);
  const deadline = t0 + budgetMin * 60000;
  const per = (performance.now() - t0) / head / callsPerTask * 8;
  console.log(`[measured] first ${head} tasks: ~${per.toFixed(0)} ms/call-equivalent at 8 concurrent`);
  estimate(`${label} (re-estimate)`, (tasks.length - head) * callsPerTask, per, 8);
  let done = head;
  await pool(tasks.slice(head), async (t, i) => { if (performance.now() > deadline) return; await fn(t, i + head); executed++; if (++done % 200 === 0) console.log(`  ${done}/${tasks.length}`); }, 8);
  console.log(`[done] ${label}: ${((performance.now() - t0) / 60000).toFixed(1)} min, executed ${executed}/${tasks.length}`);
  return { planned: tasks.length, executed };
}

export function parseChunk(): { i: number; n: number } {
  const k = process.argv.indexOf("--chunk");
  if (k < 0) return { i: 0, n: 1 };
  const [i, n] = process.argv[k + 1]!.split("/").map(Number);
  return { i: i!, n: n! };
}
export { CITIES, DIETS, dishes, restaurants, restaurantById, dishById };
