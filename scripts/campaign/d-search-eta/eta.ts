/**
 * Area D check 3: ETA correctness. One nonveg/no-allergen user per city (6 users); get_menu on all 120
 * restaurants each (720 calls) vs the key (haversine to the user's city centre; ceil(km*1.3/20*60), min 1,
 * + prep_minutes); cross-city numbers (K2); view_cart / add_to_cart ETA = max prep in cart + travel.
 * Run: pnpm exec tsx scripts/campaign/d-search-eta/eta.ts [--every k]   (k: sample every k-th restaurant)
 */
import { Mcp, estimate, pool, percentiles } from "../lib/client.ts";
import { CITIES, restaurants, dishesByRestaurant, restaurantById, haversineKm, cityCentre } from "../lib/data.ts";
import { Recorder, dishEta, travel, travelBorderline, arg, profileBody, type Prof } from "./common.ts";

const every = Number(arg("every") ?? 1);
const rec = new Recorder();
const times: number[] = [];
const rs = restaurants.filter((_, i) => i % every === 0);
const users = new Map<string, Mcp>();
for (const city of CITIES) users.set(city, await Mcp.forProfile(profileBody({ diet: "nonveg", allergens: [], city })));
const jobs = CITIES.flatMap((city) => rs.map((r) => ({ city, r })));
estimate("get_menu ETA sweep", jobs.length, 700, 8);
const cross: Record<string, { n: number; min: number; max: number; sumDelta: number }> = {};
const crossSamples: unknown[] = [];
let borderline = 0;
const t0 = Date.now();
await pool(jobs, async ({ city, r }, i) => {
  const out = await users.get(city)!.call("get_menu", { restaurant_id: r.id });
  times.push(out.ms);
  if (i === 19) { const p = percentiles(times); console.log(`[measured] p50=${p.p50}ms -> remaining ~${(((jobs.length - 20) * p.p50) / 8 / 60000).toFixed(1)} min`); }
  const same = r.city === city;
  if (!out.ok) { rec.record("get_menu succeeded", "fail", { city, restaurant: r.id, code: out.code }); return; }
  rec.record("get_menu succeeded", "pass", {});
  const menu: { dish_id: string; eta_minutes: number; prep_minutes: number }[] = out.out.dishes ?? out.out.menu ?? [];
  // M6b (PLAN §9 get_menu): another city's restaurant can't deliver, so eta_minutes is omitted (K2).
  const label = same ? "same-city dish eta_minutes (get_menu)" : "other-city dish eta_minutes omitted (get_menu, K2)";
  if (menu.length !== 25) rec.record("get_menu returns 25 dishes", "fail", { city, restaurant: r.id, n: menu.length });
  else rec.record("get_menu returns 25 dishes", "pass", {});
  if (same && travelBorderline(r, city)) borderline++;
  for (const d of menu) {
    const raw = dishesByRestaurant.get(r.id)!.find((x) => x.id === d.dish_id)!;
    const want = same ? dishEta(raw, city) : undefined;
    rec.record(label, d.eta_minutes === want ? "pass" : "fail",
      { userCity: city, restaurant: r.id, restaurantCity: r.city, dish: d.dish_id, server: d.eta_minutes, key: want, diff: d.eta_minutes - want });
    rec.record("prep_minutes in menu == data", d.prep_minutes === raw.prep_minutes ? "pass" : "fail", { restaurant: r.id, dish: d.dish_id });
    if (!same && d.eta_minutes !== undefined) {
      const key = `${city}`;
      const c = (cross[key] ??= { n: 0, min: 1e9, max: -1, sumDelta: 0 });
      c.n++; c.min = Math.min(c.min, d.eta_minutes); c.max = Math.max(c.max, d.eta_minutes); c.sumDelta += d.eta_minutes - raw.prep_minutes;
      if (crossSamples.length < 12 && d.dish_id.endsWith("1"))
        crossSamples.push({ userCity: city, restaurant: r.id, restaurantCity: r.city, dish: d.dish_id, prep: raw.prep_minutes, serverEta: d.eta_minutes,
          serverTravel: d.eta_minutes - raw.prep_minutes, keyTravel: travel(r, city),
          km: Math.round(haversineKm(r, cityCentre.get(city)!)) });
    }
  }
}, 8);
console.log(`menu sweep: ${jobs.length} calls in ${((Date.now() - t0) / 60000).toFixed(1)} min; same-city borderline-rounding restaurants: ${borderline}`);

// ---- search ETA, one unfiltered search per city (limit 25 shows all 20 open+closed) ----
for (const city of CITIES) {
  const prof: Prof = { diet: "nonveg", allergens: [], city };
  const s = await users.get(city)!.call("search_restaurants", { limit: 25 });
  if (!s.ok) { rec.record("search eta call", "fail", { city, code: s.code }); continue; }
  for (const res of s.out.results) {
    const all = dishesByRestaurant.get(res.restaurant_id)!;
    for (const d of res.matching_dishes) {
      const raw = all.find((x) => x.id === d.dish_id)!;
      rec.record("search dish eta_minutes", d.eta_minutes === dishEta(raw, city) ? "pass" : "fail", { city, restaurant: res.restaurant_id, dish: d.dish_id, server: d.eta_minutes, key: dishEta(raw, city) });
    }
    // M6b (PLAN §9): the restaurant ETA is the soonest RETURNED dish (K3).
    const wantShown = Math.min(...res.matching_dishes.map((d: { dish_id: string }) => dishEta(all.find((x) => x.id === d.dish_id)!, city)));
    rec.record("search restaurant eta (soonest returned dish)", res.eta_minutes === wantShown ? "pass" : "fail", { city, restaurant: res.restaurant_id, server: res.eta_minutes, key: wantShown });
  }
  void prof;
}

// ---- cart ETA: max prep in cart + travel ----
const cartRows: unknown[] = [];
for (const city of CITIES) {
  const open = restaurants.filter((r) => r.city === city && r.is_open).slice(0, 2);
  for (const r of open) {
    const mcp = await Mcp.forProfile(profileBody({ diet: "nonveg", allergens: [], city }));
    const ds = [...dishesByRestaurant.get(r.id)!].sort((a, b) => a.prep_minutes - b.prep_minutes || a.id.localeCompare(b.id));
    const lo = ds[0]!, hi = ds[ds.length - 1]!, mid = ds[Math.floor(ds.length / 2)]!;
    const tr = travel(r, city);
    const steps: { label: string; tool: string; args: Record<string, unknown>; wantPrep: number | null }[] = [
      { label: "empty cart", tool: "view_cart", args: {}, wantPrep: null },
      { label: `add min-prep ${lo.id} (${lo.prep_minutes}m)`, tool: "add_to_cart", args: { dish_id: lo.id, quantity: 1 }, wantPrep: lo.prep_minutes },
      { label: `add max-prep ${hi.id} (${hi.prep_minutes}m)`, tool: "add_to_cart", args: { dish_id: hi.id, quantity: 1 }, wantPrep: hi.prep_minutes },
      { label: `add mid ${mid.id} x3 (${mid.prep_minutes}m)`, tool: "add_to_cart", args: { dish_id: mid.id, quantity: 3 }, wantPrep: Math.max(hi.prep_minutes, mid.prep_minutes) },
      { label: `view`, tool: "view_cart", args: {}, wantPrep: Math.max(hi.prep_minutes, mid.prep_minutes) },
      { label: `remove max-prep ${hi.id}`, tool: "add_to_cart", args: { dish_id: hi.id, mode: "set", quantity: 0 }, wantPrep: Math.max(lo.prep_minutes, mid.prep_minutes) },
    ];
    for (const st of steps) {
      const o = await mcp.call(st.tool, st.args);
      if (!o.ok) { rec.record("cart eta step succeeded", "fail", { city, restaurant: r.id, step: st.label, code: o.code }); continue; }
      const want = st.wantPrep === null ? null : st.wantPrep + tr;
      const got = o.out.eta_minutes ?? null;
      rec.record("cart eta = max prep in cart + travel", got === want ? "pass" : "fail", { city, restaurant: r.id, step: st.label, server: got, key: want });
      cartRows.push({ city, restaurant: r.id, step: st.label, server: got, key: want });
    }
    await mcp.close();
  }
}
for (const m of users.values()) await m.close();

for (const [k, c] of Object.entries(rec.checks)) console.log(`${k}: ${c.passed}/${c.combinations} pass, ${c.failed} fail`);
console.log("cross-city (server eta of other-city dishes, by user city):", JSON.stringify(cross));
console.log("cross-city samples:", JSON.stringify(crossSamples.slice(0, 6)));
rec.save("eta.json", { every, calls: jobs.length, latency: percentiles(times), cross, crossSamples, borderline, cartRows });
