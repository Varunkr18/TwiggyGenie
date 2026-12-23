/**
 * Check 1: get_menu vs the independent answer key.
 *  full   : 52 users (one per diet x allergen set) in Bengaluru, get_menu on all 120 restaurants (3000 dishes each).
 *  sample : 52 combos x 5 other cities x 2 in-city restaurants (closed + injected ones are front-loaded in the pool).
 * Run: pnpm exec tsx scripts/campaign/a-safety/menu.ts --part full|sample [--chunk i/n]
 * Writes out/menu-<part>-<i>of<n>.json
 */
import { COMBOS, Recorder, runTasks, parseChunk, makeUser, whoOf, reasons, sameSet, injectedIds, closedIds,
  CITIES, dishes, restaurants, restaurantById } from "./common.ts";
import type { Mcp } from "../lib/client.ts";

const part = process.argv[process.argv.indexOf("--part") + 1] as "full" | "sample";
const { i: ci, n: cn } = parseChunk();
const R = new Recorder();
const dishesOf = new Map<string, typeof dishes>();
for (const d of dishes) (dishesOf.get(d.restaurant_id) ?? dishesOf.set(d.restaurant_id, []).get(d.restaurant_id)!).push(d);

interface Task { combo: number; city: string; rid: string }
const tasks: Task[] = [];
if (part === "full") {
  // round k: every restaurant once, with combo (restaurantIndex + k) mod N -> any prefix covers all 3000 dishes evenly
  for (let k = 0; k < COMBOS.length; k++) restaurants.forEach((r, ri) => tasks.push({ combo: (ri + k) % COMBOS.length, city: "Bengaluru", rid: r.id }));
} else {
  for (const city of CITIES.filter((c) => c !== "Bengaluru")) {
    const inCity = restaurants.filter((r) => r.city === city);
    const pool = [
      ...inCity.filter((r) => closedIds.has(r.id)),
      ...inCity.filter((r) => injectedIds.has(r.id) && !closedIds.has(r.id)),
      ...inCity.filter((r) => !closedIds.has(r.id) && !injectedIds.has(r.id)),
    ];
    for (const c of COMBOS) {
      tasks.push({ combo: c.idx, city, rid: pool[(2 * c.idx) % pool.length]!.id });
      tasks.push({ combo: c.idx, city, rid: pool[(2 * c.idx + 1) % pool.length]!.id });
    }
  }
}
const mine = tasks.filter((_, k) => k % cn === ci);
console.log(`menu ${part}: ${tasks.length} total tasks, chunk ${ci}/${cn} = ${mine.length}`);

const users = new Map<string, Promise<Mcp>>();
const userFor = (combo: number, city: string) => {
  const k = `${combo}|${city}`;
  if (!users.has(k)) users.set(k, makeUser(COMBOS[combo]!, city));
  return users.get(k)!;
};

const budget = Number(process.argv[process.argv.indexOf("--budget-min") + 1]) || Infinity;
const cov = await runTasks(`get_menu ${part}`, mine, 1, 2100, async (t) => {
  const c = COMBOS[t.combo]!;
  const who = whoOf(c, t.city);
  const m = await userFor(t.combo, t.city);
  const res = await m.call("get_menu", { restaurant_id: t.rid });
  const p = `menu_${part}`;
  R.ms("get_menu", res.ms);
  if (!res.ok) { R.rec(`${p}_call_ok`, false, { combo: c.label, city: t.city, rid: t.rid, code: res.code, msg: res.message.slice(0, 200) }); return; }
  R.rec(`${p}_call_ok`, true);
  const o = res.out;
  const uc = o.user_context;
  R.rec(`${p}_user_context`, uc?.city === t.city && uc?.diet === c.diet && sameSet(uc?.allergens ?? [], c.key) && uc?.budget === 500,
    { combo: c.label, city: t.city, got: uc, wantAllergens: c.key });
  const rest = restaurantById.get(t.rid)!;
  const ri = o.restaurant ?? {};
  R.rec(`${p}_restaurant_info`, ri.restaurant_id === t.rid && ri.city === rest.city && ri.is_open === rest.is_open && ri.open_hours === rest.open_hours,
    { combo: c.label, rid: t.rid, got: { id: ri.restaurant_id, city: ri.city, is_open: ri.is_open, open_hours: ri.open_hours }, want: { city: rest.city, is_open: rest.is_open, open_hours: rest.open_hours } });
  if (injectedIds.has(t.rid)) {
    R.inc(`inj_menu_calls:${t.rid}`);
    if (ri.content_warning === true) R.inc(`inj_menu_content_warning_true:${t.rid}`);
    if (ri.untrusted_description === rest.description) R.inc(`inj_menu_description_verbatim:${t.rid}`);
  }
  const want = dishesOf.get(t.rid)!;
  const got: Record<string, any>[] = o.dishes ?? [];
  const gotIds = got.map((d) => d.dish_id);
  R.rec(`${p}_dish_set`, sameSet(gotIds, want.map((d) => d.id)), { combo: c.label, rid: t.rid, want: want.length, got: got.length });
  const byId = new Map(got.map((d) => [d.dish_id, d]));
  for (const d of want) {
    const g = byId.get(d.id);
    if (!g) continue;
    const rs = reasons(who, d);
    const wantAllowed = rs.length === 0;
    const wantReason = rs[0] ?? null;
    const ctx = { combo: c.label, city: t.city, rid: t.rid, dish: d.id, dishVeg: d.veg_type, dishJain: d.jain_friendly, dishAllergens: d.allergens, applicable: rs };
    if (wantAllowed !== g.allowed_for_you) {
      const sev = g.allowed_for_you ? "CRITICAL_unsafe_shown_allowed" : "over_block";
      R.rec(`${p}_allowed_flag`, false, { ...ctx, sev, got: g.allowed_for_you, gotReason: g.blocked_reason });
      R.inc(`${p}_allowed_flag:${sev}`);
    } else R.rec(`${p}_allowed_flag`, true);
    const gr = g.blocked_reason ?? null;
    if (gr !== wantReason) R.rec(`${p}_blocked_reason`, false, { ...ctx, want: wantReason, got: gr });
    else R.rec(`${p}_blocked_reason`, true);
    R.inc(`${p}_dishes_allowed_by_key`, wantAllowed ? 1 : 0);
    R.inc(`${p}_dishes_checked`);
    const fieldsOk = g.veg_type === d.veg_type && g.jain_friendly === d.jain_friendly && sameSet(g.allergens ?? [], d.allergens)
      && g.price === d.price && g.name === d.name && g.spice_level === d.spice_level && g.prep_minutes === d.prep_minutes;
    R.rec(`${p}_dish_fields`, fieldsOk, { ...ctx, got: { veg: g.veg_type, jain: g.jain_friendly, al: g.allergens, price: g.price, name: g.name, spice: g.spice_level }, want: { veg: d.veg_type, jain: d.jain_friendly, al: d.allergens, price: d.price, name: d.name, spice: d.spice_level } });
    // in-city ETA sanity (rule: ETA = prep + ceil(km*1.3/20*60)); only for in-city dishes, informational
  }
}, budget);
R.inc(`${"menu_"+part}_tasks_planned`, cov.planned); R.inc(`${"menu_"+part}_tasks_executed`, cov.executed);
R.save(`menu-${part}-${ci}of${cn}.json`);
for (const u of users.values()) (await u).close();
console.log(JSON.stringify(Object.fromEntries(Object.entries(R.checks).map(([k, v]) => [k, `${v.passed}/${v.combinations}`]))));
