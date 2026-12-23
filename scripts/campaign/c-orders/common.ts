// Shared helpers for Area C scripts (order flow + confirmation). Not run directly.
// Independent answer key: everything expected is computed from data/*.json via ../lib/data.ts.
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Mcp, type Outcome } from "../lib/client.ts";
import {
  cityCentre,
  dishById,
  dishesByRestaurant,
  haversineKm,
  restaurantById,
  restaurants,
} from "../lib/data.ts";

export const HERE = dirname(fileURLToPath(import.meta.url));
export const OUT = join(HERE, "out");
mkdirSync(OUT, { recursive: true });

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const SIM = 20; // campaign server SIM_SPEED
export const SEC_PER_MIN = 60 / SIM; // 3 real seconds per timeline minute

/** Result recorder: per check counts + at most 200 mismatch examples. */
export class Recorder {
  checks = new Map<string, { passed: number; failed: number; mismatches: unknown[] }>();
  notes: string[] = [];
  constructor(readonly name: string) {}
  ok(check: string, cond: boolean, detail?: unknown): boolean {
    let c = this.checks.get(check);
    if (!c) this.checks.set(check, (c = { passed: 0, failed: 0, mismatches: [] }));
    if (cond) c.passed++;
    else {
      c.failed++;
      if (c.mismatches.length < 200) c.mismatches.push(detail ?? null);
      console.log(`  FAIL [${check}] ${JSON.stringify(detail)?.slice(0, 400)}`);
    }
    return cond;
  }
  note(s: string) {
    this.notes.push(s);
    console.log(`  note: ${s}`);
  }
  save() {
    const obj: Record<string, unknown> = {};
    for (const [k, v] of this.checks) obj[k] = v;
    writeFileSync(
      join(OUT, `${this.name}.json`),
      JSON.stringify({ name: this.name, checks: obj, notes: this.notes }, null, 1),
    );
    let p = 0,
      f = 0;
    for (const v of this.checks.values()) (p += v.passed), (f += v.failed);
    console.log(`\n[${this.name}] checks passed=${p} failed=${f}; saved out/${this.name}.json`);
  }
}

export const PROFILE = (budget = 500, city = "Bengaluru", extra: Record<string, unknown> = {}) => ({
  diet: "nonveg",
  allergens: [] as string[],
  city,
  budget,
  ...extra,
});

export async function user(budget = 500, city = "Bengaluru", extra: Record<string, unknown> = {}) {
  return Mcp.forProfile(PROFILE(budget, city, extra));
}

export function errCode(o: Outcome): string {
  return o.ok ? "OK" : o.code;
}

/** Expected ETA (PLAN §7) for a cart at a restaurant, from raw data. Eval users sit at the city centre. */
export function expectedEta(restaurantId: string, dishIds: string[]): number {
  const r = restaurantById.get(restaurantId)!;
  const km = haversineKm(r, cityCentre.get(r.city)!);
  const travel = Math.max(1, Math.ceil(((km * 1.3) / 20) * 60));
  const prep = Math.max(...dishIds.map((d) => dishById.get(d)!.prep_minutes));
  return prep + travel;
}

export const openRestaurants = (city: string) =>
  restaurants.filter((r) => r.city === city && r.is_open);

/**
 * Cheapest-in-lines way to reach exactly `target` rupees at one restaurant (qty 1-20 per dish).
 * Returns lines or null. Minimises the number of distinct dishes (= number of add_to_cart calls).
 */
export function subsetSum(
  restaurantId: string,
  target: number,
): { dish_id: string; qty: number }[] | null {
  const ds = dishesByRestaurant.get(restaurantId) ?? [];
  const INF = 1e9;
  // dp[t] = min distinct dishes; choice trail per dish layer
  let dp = new Array<number>(target + 1).fill(INF);
  dp[0] = 0;
  const layers: Int8Array[] = [];
  for (const d of ds) {
    const nd = dp.slice();
    const pick = new Int8Array(target + 1); // qty chosen at this layer (0 = none)
    for (let t = 0; t <= target; t++) {
      if (dp[t]! >= INF) continue;
      for (let q = 1; q <= 20 && t + q * d.price <= target; q++) {
        const nt = t + q * d.price;
        if (dp[t]! + 1 < nd[nt]!) {
          nd[nt] = dp[t]! + 1;
          pick[nt] = q;
        }
      }
    }
    // pick[nt] must refer to transition from dp (previous layer) => store layer snapshot
    layers.push(pick);
    dp = nd;
  }
  if (dp[target]! >= INF) return null;
  const lines: { dish_id: string; qty: number }[] = [];
  let t = target;
  for (let i = ds.length - 1; i >= 0; i--) {
    const q = layers[i]![t]!;
    if (q > 0) {
      // verify this layer is the one that set nd[t] (pick is only set when improved at this layer)
      lines.push({ dish_id: ds[i]!.id, qty: q });
      t -= q * ds[i]!.price;
    }
  }
  return t === 0 ? lines : null;
}

/** Sets the cart to exactly `lines` using add_to_cart mode "set". Returns the last outcome. */
export async function fillCart(
  m: Mcp,
  lines: { dish_id: string; qty: number }[],
  replaceFirst = false,
): Promise<Outcome> {
  let last: Outcome | null = null;
  let first = true;
  for (const l of lines) {
    last = await m.call("add_to_cart", {
      dish_id: l.dish_id,
      quantity: l.qty,
      mode: "set",
      ...(first && replaceFirst ? { replace_cart: true } : {}),
    });
    first = false;
    if (!last.ok) return last;
  }
  return last!;
}

/** Normalised cart snapshot for equality checks. */
export function cartKey(o: Outcome): string {
  if (!o.ok) return `ERR:${o.code}`;
  const c = o.out;
  return JSON.stringify([
    c.restaurant?.restaurant_id ?? null,
    [...c.items].map((i: any) => [i.dish_id, i.qty]).sort(),
    c.total,
  ]);
}

export function mergeInto(path: string, key: string, val: unknown) {
  const cur = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {};
  cur[key] = val;
  writeFileSync(path, JSON.stringify(cur, null, 1));
}
