/**
 * Area D check 1+4: every search filter alone and in pairs/triples, 2 profiles x 6 cities, compared with the
 * independent key (restaurant ids+order, dish ids, ETAs, hidden count, limit) and sort order.
 * Run per city:  pnpm exec tsx scripts/campaign/d-search-eta/filters.ts --city Bengaluru   (or "all", sequential)
 * Optional: --every k  (deterministic sampling of every k-th case).
 */
import { Mcp, estimate, pool, percentiles } from "../lib/client.ts";
import { CITIES } from "../lib/data.ts";
import { buildCases, every } from "./cases.ts";
import { Recorder, PROFILES, compare, arg, profileBody, type SArgs, type Prof } from "./common.ts";

const cityArg = arg("city") ?? "all";
const cities = cityArg === "all" ? [...CITIES] : [cityArg];

for (const city of cities) {
  const rec = new Recorder();
  const cases = buildCases(city);
  const jobs = PROFILES.flatMap((pr) => cases.map((args) => ({ pr, args })));
  estimate(`filters ${city}`, jobs.length, 1000, 8);
  const users = new Map<string, Mcp>();
  for (const pr of PROFILES) users.set(pr.label, await Mcp.forProfile(profileBody({ ...pr, city })));
  const times: number[] = [];
  let errors = 0;
  const t0 = Date.now();
  await pool(jobs, async ({ pr, args }, i) => {
    const prof: Prof = { diet: pr.diet, allergens: pr.allergens, city };
    const r = await users.get(pr.label)!.call("search_restaurants", args as Record<string, unknown>);
    times.push(r.ms);
    if (i === 19) {
      const p = percentiles(times);
      console.log(`[measured] first 20 calls p50=${p.p50}ms p95=${p.p95}ms -> remaining ~${(((jobs.length - 20) * p.p50) / 8 / 60000).toFixed(1)} min`);
    }
    if (!r.ok) {
      errors++;
      rec.record("call succeeded", "fail", { profile: pr.label, city, args, code: r.code, message: r.message.slice(0, 200) });
      return;
    }
    rec.record("call succeeded", "pass", {});
    const cmp = compare(prof, args, r.out);
    for (const [name, st] of Object.entries(cmp.checks)) rec.record(name, st, { profile: pr.label, city, args, ...cmp.detail });
    // K3 evidence: restaurant eta equals min over shown dishes?
    for (const res of r.out.results ?? []) {
      const shownMin = Math.min(...res.matching_dishes.map((d: { eta_minutes: number }) => d.eta_minutes));
      rec.record("K3 restaurant eta == min eta of SHOWN dishes", res.eta_minutes === shownMin ? "pass" : "fail",
        { profile: pr.label, city, args, restaurant: res.restaurant_id, restaurantEta: res.eta_minutes, shownMin });
    }
  }, 8);
  console.log(`[${city}] ${jobs.length} searches in ${((Date.now() - t0) / 60000).toFixed(1)} min, errors=${errors}, sampling every=${every}`);
  for (const [k, c] of Object.entries(rec.checks)) console.log(`  ${k}: ${c.passed}/${c.combinations} pass, ${c.failed} fail, ${c.ambiguous} ambiguous`);
  rec.save(`filters-${city}.json`, { city, cases: cases.length, jobs: jobs.length, every, latency: percentiles(times) });
  for (const m of users.values()) await m.close();
}
