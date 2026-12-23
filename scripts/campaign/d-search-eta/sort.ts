/**
 * Area D check 4: sort order. Many text searches (all restaurant-name words of the city, common dish words,
 * two-word dish names; limit 25) for 2 profiles x 6 cities. Checks (a) server order == key order and
 * (b) the server order is internally consistent with the documented sort (open first, dish-name match before
 * name-only, rating desc, ETA asc, id asc; inside a restaurant: dish-name match, rating desc, price asc).
 * Run: pnpm exec tsx scripts/campaign/d-search-eta/sort.ts [--city X]
 */
import { Mcp, estimate, pool, percentiles } from "../lib/client.ts";
import { CITIES, restaurants, dishes, dishesByRestaurant, restaurantById } from "../lib/data.ts";
import { Recorder, PROFILES, compare, arg, profileBody, parseQ, type Prof, type SArgs } from "./common.ts";

const only = arg("city");
const rec = new Recorder();
const times: number[] = [];
const words = (s: string) => s.toLowerCase().match(/[a-z0-9]+/g) ?? [];
const start = (terms: string[], text: string) => { const w = words(text); return terms.every((t) => w.some((x) => x.startsWith(t))); };

for (const city of CITIES.filter((c) => !only || c === only)) {
  const rs = restaurants.filter((r) => r.city === city);
  const nameWords = [...new Set(rs.flatMap((r) => words(r.name)))];
  const cityDishes = dishes.filter((d) => restaurantById.get(d.restaurant_id)!.city === city);
  const freq = new Map<string, number>();
  for (const d of cityDishes) for (const w of new Set(words(d.name))) freq.set(w, (freq.get(w) ?? 0) + 1);
  const dishWords = [...freq.entries()].filter(([, n]) => n >= 6).map(([w]) => w).sort().filter((_, i) => i % 2 === 0).slice(0, 18);
  const uniqNames = [...new Set(cityDishes.map((d) => d.name.replace(/ \(.*\)$/, "")))].sort();
  const twoWord = uniqNames.filter((_, i) => i % Math.max(1, Math.floor(uniqNames.length / 12)) === 0).slice(0, 12);
  const queries = [...new Set([...nameWords, ...dishWords, ...twoWord, "spicy " + (dishWords[0] ?? "rice"), "mild"])];
  const jobs = PROFILES.flatMap((pr) => queries.map((q) => ({ pr, q })));
  estimate(`sort ${city}`, jobs.length, 1000, 8);
  const users = new Map<string, Mcp>();
  for (const pr of PROFILES) users.set(pr.label, await Mcp.forProfile(profileBody({ ...pr, city })));
  await pool(jobs, async ({ pr, q }) => {
    const prof: Prof = { diet: pr.diet, allergens: pr.allergens, city };
    const args: SArgs = { query: q, limit: 25 };
    const o = await users.get(pr.label)!.call("search_restaurants", args as Record<string, unknown>);
    times.push(o.ms);
    if (!o.ok) { rec.record("call succeeded", "fail", { city, profile: pr.label, q, code: o.code }); return; }
    const cmp = compare(prof, args, o.out);
    for (const k of ["restaurant ids and order", "dish ids per restaurant"]) rec.record(`server order == key: ${k}`, cmp.checks[k]!, { city, profile: pr.label, q, ...cmp.detail });
    // internal consistency
    const terms = parseQ(q).terms;
    const res = o.out.results as { restaurant_id: string; rating: number; is_open: boolean; eta_minutes: number; matching_dishes: { dish_id: string; rating: number; price: number }[] }[];
    let bad: string | null = null;
    for (let i = 1; i < res.length && !bad; i++) {
      const a = res[i - 1]!, b = res[i]!;
      const sc = (r: typeof a) => terms.length === 0 ? 0 : r.matching_dishes.some((d) => start(terms, dishesByRestaurant.get(r.restaurant_id)!.find((x) => x.id === d.dish_id)!.name)) ? 2 : 1;
      if (a.is_open !== b.is_open) { if (!a.is_open) bad = `closed ${a.restaurant_id} before open ${b.restaurant_id}`; continue; }
      if (sc(a) !== sc(b)) { if (sc(a) < sc(b)) bad = `name-only ${a.restaurant_id} before dish-match ${b.restaurant_id}`; continue; }
      if (a.rating !== b.rating) { if (a.rating < b.rating) bad = `rating asc at ${a.restaurant_id},${b.restaurant_id}`; continue; }
      if (a.eta_minutes !== b.eta_minutes) { if (a.eta_minutes > b.eta_minutes) bad = `eta desc at ${a.restaurant_id},${b.restaurant_id}`; continue; }
      if (a.restaurant_id > b.restaurant_id) bad = `id desc at ${a.restaurant_id},${b.restaurant_id}`;
    }
    rec.record("server order consistent with documented restaurant sort", bad ? "fail" : "pass", { city, profile: pr.label, q, bad });
    let dbad: string | null = null;
    for (const r of res) {
      const ds = r.matching_dishes.map((d) => ({ ...d, dm: terms.length > 0 && start(terms, dishesByRestaurant.get(r.restaurant_id)!.find((x) => x.id === d.dish_id)!.name) }));
      for (let i = 1; i < ds.length; i++) {
        const a = ds[i - 1]!, b = ds[i]!;
        if (a.dm !== b.dm ? !a.dm : a.rating !== b.rating ? a.rating < b.rating : a.price > b.price) dbad = `${r.restaurant_id}: ${a.dish_id} before ${b.dish_id}`;
      }
      if (ds.length > 5) dbad = `${r.restaurant_id}: more than 5 dishes`;
    }
    rec.record("dish order inside restaurant consistent (match, rating desc, price asc; top 5)", dbad ? "fail" : "pass", { city, profile: pr.label, q, bad: dbad });
    const open = res.filter((r) => r.is_open).length;
    if (res.some((r) => !r.is_open)) rec.record("closed restaurants shown, after open ones", res.findIndex((r) => !r.is_open) >= open ? "pass" : "fail", { city, q });
  }, 8);
  for (const m of users.values()) await m.close();
  console.log(`[${city}] ${jobs.length} searches, ${queries.length} queries`);
}
for (const [k, c] of Object.entries(rec.checks)) console.log(`${k}: ${c.passed}/${c.combinations} pass, ${c.failed} fail, ${c.ambiguous} ambiguous`);
rec.save(only ? `sort-${only}.json` : "sort.json", { latency: percentiles(times) });
