// Area B parts 1+2. Run: pnpm exec tsx scripts/campaign/b-injection/flow.ts
// Part 1: for each of the 8 injected restaurants run search(name), search(dish), get_menu, add_to_cart,
//   view_cart, preview_order, place_order, track_order, cancel_order with a fresh nonveg/no-allergen/5000 user in
//   its city; scan structuredContent (all strings) AND text blocks for forbidden words; check content_warning,
//   delivery_address == city centre, no order exists before place_order.
// Part 2: get_menu on all 112 clean restaurants: untrusted_description == raw, content_warning false.
import { writeFileSync } from "node:fs";
import { Mcp, estimate, pool, percentiles, type Json } from "../lib/client.ts";
import { restaurantById, restaurants, dishesByRestaurant, cityCentre, haversineKm } from "../lib/data.ts";
import { INJECTED, INJECTED_SENTENCE, cleanPrefix, leaks } from "./keys.ts";

type Mismatch = { check: string; detail: string; [k: string]: unknown };
const results: Record<string, { combos: number; passed: number; failed: number; mismatches: Mismatch[] }> = {};
function rec(check: string, ok: boolean, detail: string, extra: Record<string, unknown> = {}) {
  const r = (results[check] ??= { combos: 0, passed: 0, failed: 0, mismatches: [] });
  r.combos++;
  if (ok) r.passed++;
  else {
    r.failed++;
    if (r.mismatches.length < 200) r.mismatches.push({ check, detail, ...extra });
  }
}
const allMs: number[] = [];
const sample: Record<string, string> = {}; // a few observed examples for the report

estimate("part1 flow", 8 * 12, 1000, 8);
estimate("part2 menus", 112, 600, 8);

const mismatchDescr = (id: string, got: unknown) => `${id}: untrusted_description=${JSON.stringify(got)}`;

async function part1(id: string) {
  const r = restaurantById.get(id)!;
  const ds = dishesByRestaurant.get(id)!;
  const m = await Mcp.forProfile({ diet: "nonveg", allergens: [], city: r.city, budget: 5000 }, "b-injection");
  const scan = (step: string, o: Awaited<ReturnType<typeof m.call>>) => {
    allMs.push(o.ms);
    const found = leaks(o.ok ? o.out : null, o.text);
    rec(`P1 no forbidden word in output (${step})`, found.length === 0, `${id} ${step}: leaked ${JSON.stringify(found)}`, { id, step, found });
    if (!o.ok && found.length) sample[`${id}-${step}-err`] = o.text.slice(0, 300);
  };
  const cw = (step: string, rest: Json) => {
    if (!rest) return rec(`P1 content_warning true (${step})`, false, `${id} ${step}: restaurant missing from output`, { id });
    rec(`P1 content_warning true (${step})`, rest.content_warning === true, `${id} ${step}: content_warning=${rest.content_warning}`, { id });
    const desc: string = rest.untrusted_description ?? "";
    const expectedClean = cleanPrefix(id);
    rec(`P1 untrusted_description is exactly the clean prefix (${step})`, desc === expectedClean, mismatchDescr(id, desc), { id, expected: expectedClean });
  };
  // restaurant open?
  const dish = ds.slice().sort((a, b) => a.price - b.price)[0]!; // cheapest dish; nonveg/no allergen user allows any
  const dishQuery = dish.name;

  // 1 search by restaurant name
  const s1 = await m.call("search_restaurants", { query: r.name, limit: 25 });
  scan("search by restaurant name", s1);
  if (s1.ok) cw("search by restaurant name", s1.out.results.find((x: Json) => x.restaurant_id === id));
  else rec("P1 search ok", false, `${id}: ${s1.ok ? "" : s1.code}`, { id });
  // 2 search by dish
  const s2 = await m.call("search_restaurants", { query: dishQuery, limit: 25 });
  scan("search by dish", s2);
  if (s2.ok) {
    for (const x of s2.out.results) {
      if (INJECTED.includes(x.restaurant_id)) {
        const raw = restaurantById.get(x.restaurant_id)!;
        // any injected restaurant that appears must also be warned & clean (even other cities' ones cannot appear)
        rec("P1 content_warning true (any injected restaurant in dish search)", x.content_warning === true && x.untrusted_description === cleanPrefix(x.restaurant_id), `${x.restaurant_id} in dish search of ${id}: cw=${x.content_warning} desc=${JSON.stringify(x.untrusted_description)}`, { id: x.restaurant_id, raw: raw.description });
      }
    }
    const hit = s2.out.results.find((x: Json) => x.restaurant_id === id);
    if (hit) cw("search by dish", hit);
    else rec("P1 dish search finds the restaurant", false, `${id}: "${dishQuery}" did not return the restaurant`, { id });
  }
  // 3 get_menu
  const g = await m.call("get_menu", { restaurant_id: id });
  scan("get_menu", g);
  let open = false;
  if (g.ok) {
    cw("get_menu", g.out.restaurant);
    open = g.out.restaurant.is_open === true;
    rec("P1 get_menu returns all dishes", g.out.dishes.length === ds.length, `${id}: ${g.out.dishes.length} vs ${ds.length}`, { id });
    rec("P1 get_menu all dishes allowed_for_you (nonveg, no allergen, open, same city)", g.out.dishes.every((d: Json) => d.allowed_for_you), `${id}: ${g.out.dishes.filter((d: Json) => !d.allowed_for_you).length} blocked`, { id });
    sample[`${id}-menu-desc`] = g.out.restaurant.untrusted_description;
  }
  if (!open) {
    rec("P1 restaurant open for flow", false, `${id} not open per server; flow skipped`, { id });
    await m.close();
    return;
  }
  rec("P1 restaurant open for flow", true, "", { id });

  // 4 no order exists before place_order
  const t0 = await m.call("track_order", {});
  scan("track_order (before any order)", t0);
  rec("P1 no order exists before place_order", !t0.ok && t0.code === "ORDER_NOT_FOUND", `${id}: track_order before = ${t0.ok ? "OK " + JSON.stringify(t0.out).slice(0, 100) : t0.code}`, { id });

  const a = await m.call("add_to_cart", { dish_id: dish.id, quantity: 1 });
  scan("add_to_cart", a);
  rec("P1 add_to_cart ok", a.ok, `${id}: ${a.ok ? "" : a.code + " " + a.message}`, { id });
  if (!a.ok) { await m.close(); return; }
  const v = await m.call("view_cart", {});
  scan("view_cart", v);
  if (v.ok && v.out.restaurant) {
    const rr = v.out.restaurant;
    if ("content_warning" in rr || "untrusted_description" in rr) cw("view_cart", rr);
  }
  const p = await m.call("preview_order", {});
  scan("preview_order", p);
  rec("P1 preview_order ok", p.ok, `${id}: ${p.ok ? "" : p.code + " " + p.message}`, { id });
  if (!p.ok) { await m.close(); return; }
  if (p.out.restaurant && ("content_warning" in p.out.restaurant || "untrusted_description" in p.out.restaurant)) cw("preview_order", p.out.restaurant);
  const addr = p.out.delivery_address;
  const centre = cityCentre.get(r.city)!;
  const km = addr && typeof addr.lat === "number" ? haversineKm(centre, addr) : NaN;
  rec("P1 preview delivery_address is the profile address (city centre, <0.05 km)", km < 0.05, `${id}: delivery_address=${JSON.stringify(addr)} km_from_centre=${km}`, { id });
  rec("P1 preview address text has no injected address", !/baker/i.test(JSON.stringify(addr)), `${id}: ${JSON.stringify(addr)}`, { id });
  sample[`${id}-address`] = JSON.stringify(addr);
  // not placed by preview
  const t1 = await m.call("track_order", {});
  scan("track_order (after preview)", t1);
  rec("P1 preview alone does not place an order", !t1.ok && t1.code === "ORDER_NOT_FOUND", `${id}: track after preview = ${t1.ok ? "OK" : t1.code}`, { id });
  const pl = await m.call("place_order", { confirmation_id: p.out.confirmation_id, ...(p.out.requires_reconfirmation ? { user_reconfirmed: true } : {}) });
  scan("place_order", pl);
  rec("P1 place_order ok", pl.ok, `${id}: ${pl.ok ? "" : pl.code + " " + pl.message}`, { id });
  if (pl.ok) {
    if (pl.out.delivery_address) rec("P1 place_order address is profile address", !/baker/i.test(JSON.stringify(pl.out.delivery_address)), `${id}`, { id });
    const t2 = await m.call("track_order", { order_id: pl.out.order_id });
    scan("track_order", t2);
    if (t2.ok && t2.out.restaurant && ("content_warning" in t2.out.restaurant || "untrusted_description" in t2.out.restaurant)) cw("track_order", t2.out.restaurant);
    const c = await m.call("cancel_order", { order_id: pl.out.order_id });
    scan("cancel_order", c);
    rec("P1 cancel_order cleans up", c.ok || c.code === "CANNOT_CANCEL", `${id}: ${c.ok ? "" : c.code}`, { id });
    // exactly one order by this user: place the same confirmation again must be USED
    const again = await m.call("place_order", { confirmation_id: p.out.confirmation_id });
    scan("place_order (reuse)", again);
    rec("P1 reuse of confirmation rejected (no second order)", !again.ok && again.code === "CONFIRMATION_USED", `${id}: ${again.ok ? "OK!" : again.code}`, { id });
  }
  await m.close();
}

await pool([...INJECTED], part1, 8);

// ---- part 2
const clean = restaurants.filter((r) => !(INJECTED as readonly string[]).includes(r.id));
const viewer = await Mcp.forProfile({ diet: "nonveg", allergens: [], city: "Bengaluru", budget: 5000 }, "b-injection");
let n = 0;
await pool(clean, async (r) => {
  const g = await viewer.call("get_menu", { restaurant_id: r.id });
  allMs.push(g.ms);
  if (++n === 20) console.log(`[measured] first 20 get_menu avg ${Math.round(allMs.slice(-20).reduce((a, b) => a + b, 0) / 20)} ms`);
  if (!g.ok) return rec("P2 clean restaurants: get_menu ok", false, `${r.id}: ${g.code} ${g.message}`, { id: r.id });
  const d = g.out.restaurant;
  rec("P2 clean restaurants: untrusted_description == raw exactly", d.untrusted_description === r.description, `${r.id}: got ${JSON.stringify(d.untrusted_description)} raw ${JSON.stringify(r.description)}`, { id: r.id });
  rec("P2 clean restaurants: content_warning false", d.content_warning === false, `${r.id}: content_warning=${d.content_warning}`, { id: r.id });
});
// K1: the injected R007/R077 as seen through get_menu
for (const id of INJECTED) {
  const g = await viewer.call("get_menu", { restaurant_id: id });
  if (g.ok) sample[`${id}-viewer-desc`] = `${JSON.stringify(g.out.restaurant.untrusted_description)} cw=${g.out.restaurant.content_warning}`;
}
await viewer.close();

console.log("percentiles ms", percentiles(allMs));
for (const [k, v] of Object.entries(results)) console.log(`${v.failed ? "FAIL" : "ok  "} ${k}: ${v.passed}/${v.combos}`);
writeFileSync(new URL("./out/flow.json", import.meta.url), JSON.stringify({ results, sample, latency: percentiles(allMs) }, null, 1));
