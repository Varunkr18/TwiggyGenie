/**
 * Merges out/*.json into docs/notes/campaign/D-search-eta.results.json (full counts, <= 200 mismatch examples per
 * check) and prints the coverage table + extra stats (K2 numbers, K3 rates, rounding sensitivity, non-vacuity).
 * Run after filters.ts, eta.ts, edges.ts, sort.ts, intents.ts:  pnpm exec tsx scripts/campaign/d-search-eta/merge.ts
 */
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { ROOT, CITIES, restaurants, haversineKm, cityCentre } from "../lib/data.ts";
import { OUT, PROFILES, keySearch, type CheckStat } from "./common.ts";
import { buildCases } from "./cases.ts";

const merged: Record<string, CheckStat & { source: string }> = {};
const files = readdirSync(OUT).filter((f) => f.endsWith(".json") && !f.endsWith("-table.json"));
for (const f of files) {
  const src = f.startsWith("filters-") ? "filters" : f.replace(".json", "");
  const j = JSON.parse(readFileSync(join(OUT, f), "utf8"));
  if (!j.checks) continue;
  for (const [name, c] of Object.entries(j.checks as Record<string, CheckStat>)) {
    const k = `${src}: ${name}`;
    const m = (merged[k] ??= { combinations: 0, passed: 0, failed: 0, ambiguous: 0, examples: [], source: src });
    m.combinations += c.combinations; m.passed += c.passed; m.failed += c.failed; m.ambiguous += c.ambiguous;
    for (const e of c.examples) if (m.examples.length < 200) m.examples.push(e);
  }
}
const eta = JSON.parse(readFileSync(join(OUT, "eta.json"), "utf8"));
let n = 0, sum = 0, mn = 1e9, mx = 0;
for (const c of Object.values(eta.cross as Record<string, { n: number; min: number; max: number; sumDelta: number }>)) { n += c.n; sum += c.sumDelta; mn = Math.min(mn, c.min); mx = Math.max(mx, c.max); }
// rounding sensitivity: how often would floor/round differ from ceil (so an off-by-one WOULD be caught)
let pairs = 0, ceilNeRound = 0, ceilNeFloorPlus1 = 0;
for (const r of restaurants) for (const city of CITIES) {
  if (r.city !== city) continue;
  const x = ((haversineKm(r, cityCentre.get(city)!) * 1.3) / 20) * 60;
  pairs++; if (Math.ceil(x) !== Math.round(x)) ceilNeRound++; if (Math.ceil(x) !== Math.floor(x) + 1) ceilNeFloorPlus1++;
}
// contradictory-note population: query given, 0 results, hidden > 0 (key)
let contradictory = 0, queryZeroCases = 0;
for (const city of CITIES) for (const pr of PROFILES) for (const args of buildCases(city)) {
  if (!args.query) continue;
  const k = keySearch({ ...pr, city }, args);
  if (k.results.length === 0) { queryZeroCases++; if (k.hidden > 0) contradictory++; }
}
const extra = {
  cross_city: { dishes: n, mean_travel_minutes: Math.round(sum / n), min_eta: mn, max_eta: mx },
  rounding_sensitivity: { same_city_restaurant_pairs: pairs, ceil_ne_round: ceilNeRound, ceil_ne_floor_plus_1: ceilNeFloorPlus1 },
  contradictory_note_cases_in_filters_set: { query_zero_result_cases: queryZeroCases, with_hidden_gt0: contradictory },
};
const out = { area: "D search/filters/ETA", generated: new Date().toISOString(), extra, checks: merged, eta_summary: { latency: eta.latency, borderline: eta.borderline } };
mkdirSync(join(ROOT, "docs/notes/campaign"), { recursive: true });
writeFileSync(join(ROOT, "docs/notes/campaign/D-search-eta.results.json"), JSON.stringify(out, null, 1));
for (const [k, c] of Object.entries(merged)) console.log(`${k} | ${c.combinations} | ${c.passed} | ${c.failed} | ${c.ambiguous}`);
console.log(JSON.stringify(extra));
