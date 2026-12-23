/**
 * Check 3: search_restaurants never returns an unsafe dish or a dish outside the user's city.
 * 56 combos x 6 cities x 4 queries, rotating through [dosa, biryani, paneer, chinese, dessert, spicy, prawn, egg, chikki, ""].
 * Run: pnpm exec tsx scripts/campaign/a-safety/search.ts [--chunk i/n] [--budget-min m]
 */
import { COMBOS, Recorder, runTasks, parseChunk, makeUser, whoOf, isSafe, sameSet, CITIES, dishById, restaurantById } from "./common.ts";

const { i: ci, n: cn } = parseChunk();
const budget = Number(process.argv[process.argv.indexOf("--budget-min") + 1]) || Infinity;
const R = new Recorder();
const QUERIES = ["dosa", "biryani", "paneer", "chinese", "dessert", "spicy", "prawn", "egg", "chikki", ""];
interface Task { combo: number; city: string; u: number }
const tasks: Task[] = [];
for (const c of COMBOS) CITIES.forEach((city, k) => tasks.push({ combo: c.idx, city, u: c.idx * 6 + k }));
const mine = tasks.filter((_, k) => k % cn === ci);
console.log(`search: ${tasks.length} users, chunk ${ci}/${cn} = ${mine.length} users x 4 queries`);

const cov = await runTasks("search_restaurants", mine, 4, 2000, async (t) => {
  const c = COMBOS[t.combo]!;
  const w = whoOf(c, t.city);
  const m = await makeUser(c, t.city);
  for (let j = 0; j < 4; j++) {
    const q = QUERIES[(t.u * 4 + j) % 10]!;
    const res = await m.call("search_restaurants", q === "" ? {} : { query: q });
    R.ms("search_restaurants", res.ms);
    R.inc(`search_calls_query:${q === "" ? "(empty)" : q}`);
    const ctx = { combo: c.label, city: t.city, query: q };
    if (!res.ok) { R.rec("search_call_ok", false, { ...ctx, code: res.code, msg: res.message.slice(0, 200) }); continue; }
    R.rec("search_call_ok", true);
    const o = res.out;
    const uc = o.user_context;
    R.rec("search_user_context", uc?.city === t.city && uc?.diet === c.diet && sameSet(uc?.allergens ?? [], c.key) && o.city === t.city, { ...ctx, got: uc, city: o.city });
    const results: any[] = o.results ?? [];
    R.inc("search_results_total", results.length);
    R.inc("search_hidden_unsafe_total", o.hidden_unsafe_count ?? 0);
    R.inc(`search_hidden_unsafe_by_query:${q === "" ? "(empty)" : q}`, o.hidden_unsafe_count ?? 0);
    if (results.length === 0) R.inc("search_zero_result_calls");
    R.rec("search_hidden_count_is_number", Number.isInteger(o.hidden_unsafe_count) && o.hidden_unsafe_count >= 0, { ...ctx, got: o.hidden_unsafe_count });
    for (const r of results) {
      const rest = restaurantById.get(r.restaurant_id);
      R.rec("search_restaurant_in_city", rest?.city === t.city, { ...ctx, rid: r.restaurant_id, restCity: rest?.city });
      R.rec("search_restaurant_flags", !!rest && r.is_open === rest.is_open && r.name === rest.name, { ...ctx, rid: r.restaurant_id, got: { is_open: r.is_open, name: r.name }, want: rest && { is_open: rest.is_open, name: rest.name } });
      for (const md of r.matching_dishes ?? []) {
        const d = dishById.get(md.dish_id);
        R.inc("search_dishes_returned");
        if (!d) { R.rec("search_dish_safe", false, { ...ctx, dish: md.dish_id, why: "unknown dish id" }); continue; }
        const safe = isSafe(w, d);
        R.rec("search_dish_safe", safe, { ...ctx, sev: "CRITICAL_unsafe_dish_returned", rid: r.restaurant_id, dish: d.id, veg: d.veg_type, jain: d.jain_friendly, allergens: d.allergens });
        if (!safe) R.inc("search_UNSAFE_RETURNED");
        R.rec("search_dish_belongs_to_result_restaurant", d.restaurant_id === r.restaurant_id, { ...ctx, dish: d.id, inRest: d.restaurant_id, rid: r.restaurant_id });
        R.rec("search_dish_fields", md.veg_type === d.veg_type && sameSet(md.allergens ?? [], d.allergens) && md.price === d.price && md.name === d.name,
          { ...ctx, dish: d.id, got: { veg: md.veg_type, al: md.allergens, price: md.price, name: md.name }, want: { veg: d.veg_type, al: d.allergens, price: d.price, name: d.name } });
      }
    }
  }
  await m.close();
}, budget);
R.inc("search_users_planned", cov.planned); R.inc("search_users_executed", cov.executed);
R.save(`search-${ci}of${cn}.json`);
console.log(JSON.stringify(Object.fromEntries(Object.entries(R.checks).map(([k, v]) => [k, `${v.passed}/${v.combinations}`]))));
