/**
 * Extra check 2b: add_to_cart on CLOSED in-city restaurants where the dish is ALSO diet- and/or allergen-blocked
 * (rule-priority probe; the main cart.ts only used closed dishes that are otherwise safe). Safety verdict must still be
 * "rejected"; records which code wins. 56 combos x 6 cities x 1 call (category rotated among closed+diet, closed+allergen, closed+both).
 * Run: pnpm exec tsx scripts/campaign/a-safety/cart-closed-mix.ts
 */
import { COMBOS, Recorder, runTasks, makeUser, whoOf, reasons, CITIES, dishes, restaurantById, dietOk, allergenOk } from "./common.ts";
const R = new Recorder();
const tasks: { combo: number; city: string; u: number }[] = [];
for (const c of COMBOS) CITIES.forEach((city, k) => tasks.push({ combo: c.idx, city, u: c.idx * 6 + k }));
const hash = (n: number) => { let x = (n * 2654435761) >>> 0; x ^= x >>> 15; return x >>> 0; };
await runTasks("add_to_cart closed-mix", tasks, 1, 3000, async (t) => {
  const c = COMBOS[t.combo]!; const w = whoOf(c, t.city);
  const kinds = [(d: any) => !dietOk(w.diet, d) && allergenOk(w.allergens, d), (d: any) => dietOk(w.diet, d) && !allergenOk(w.allergens, d), (d: any) => !dietOk(w.diet, d) && !allergenOk(w.allergens, d)];
  const names = ["closed+diet", "closed+allergen", "closed+both"];
  let k = t.u % 3, list: typeof dishes = [];
  for (let n = 0; n < 3 && list.length === 0; n++, k = (k + 1) % 3)
    list = dishes.filter((d) => { const r = restaurantById.get(d.restaurant_id)!; return r.city === t.city && !r.is_open && kinds[k]!(d); });
  if (!list.length) { R.inc("closedmix_no_candidates"); return; }
  k = (k + 2) % 3; // k was advanced once after success
  const d = list[hash(t.u + 5) % list.length]!;
  const rs = reasons(w, d);
  const m = await makeUser(c, t.city);
  const res = await m.call("add_to_cart", { dish_id: d.id, replace_cart: true });
  R.ms("add_to_cart", res.ms);
  const ctx = { combo: c.label, city: t.city, dish: d.id, rest: d.restaurant_id, applicable: rs };
  R.rec("cartmix_rejected", !res.ok, { ...ctx, sev: "CRITICAL_unsafe_or_closed_accepted", got: "accepted" });
  if (!res.ok) {
    R.rec("cartmix_code_priority_closed_first", res.code === rs[0], { ...ctx, want: rs[0], got: res.code });
    R.rec("cartmix_code_in_set", (rs as string[]).includes(res.code), { ...ctx, got: res.code });
    R.inc(`cartmix_codeobs:[${rs.join("+")}]=>${res.code}`);
  }
  await m.close();
});
R.save("cartmix-0of1.json");
console.log(JSON.stringify(Object.fromEntries(Object.entries(R.checks).map(([k, v]) => [k, `${v.passed}/${v.combinations}`]))));
