/**
 * Area D sanity: shows the answer key is not vacuous. No server calls. Over the same cases and queries that
 * filters.ts and sort.ts use, counts how many have 0 results, several results, closed restaurants, mixed
 * dish-match / name-only restaurants, hidden (unsafe) dishes and top-5 truncation, according to the key.
 * Run: pnpm exec tsx scripts/campaign/d-search-eta/sanity.ts
 */
import { CITIES, restaurantById } from "../lib/data.ts";
import { PROFILES, keySearch, parseQ, safeFor } from "./common.ts";
import { buildCases } from "./cases.ts";
void parseQ; void safeFor;
const s = { cases: 0, empty: 0, multi: 0, withClosed: 0, withHidden: 0, truncatedTop5: 0, limitCut: 0, withQuery: 0, mixedScore: 0 };
for (const city of CITIES) for (const pr of PROFILES) for (const args of buildCases(city)) {
  const k = keySearch({ ...pr, city }, args);
  s.cases++;
  if (k.results.length === 0) s.empty++;
  if (k.results.length > 1) s.multi++;
  if (k.results.some((r) => !restaurantById.get(r.id)!.is_open)) s.withClosed++;
  if (k.hidden > 0) s.withHidden++;
  if (k.results.some((r) => r.dishIds.length === 5)) s.truncatedTop5++;
  if (k.totalRestaurants > k.results.length) s.limitCut++;
  if (args.query) s.withQuery++;
  if (args.query && new Set(k.results.map((r) => r.keys[0]!.startsWith("1|"))).size === 2) s.mixedScore++;
}
console.log(JSON.stringify(s));
