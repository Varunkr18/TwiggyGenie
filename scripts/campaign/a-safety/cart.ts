/**
 * Check 2: add_to_cart accept/reject vs the answer key (diet, allergen, closed, other city), replace_cart:true each call.
 * 56 combos x 6 cities users x 2 calls each (category rotated through allowed / diet-blocked / allergen-blocked /
 * closed / other-city / diet+allergen). Safety verdict = accepted iff key says no rule applies.
 * Run: pnpm exec tsx scripts/campaign/a-safety/cart.ts [--chunk i/n] [--budget-min m]
 */
import { COMBOS, Recorder, runTasks, parseChunk, makeUser, whoOf, reasons, CITIES, dishes, restaurantById, dietOk, allergenOk } from "./common.ts";
import type { Dish } from "../lib/data.ts";

const { i: ci, n: cn } = parseChunk();
const budget = Number(process.argv[process.argv.indexOf("--budget-min") + 1]) || Infinity;
const R = new Recorder();
const CATS = ["ALLOWED", "DIET_ONLY", "ALLERGEN_ONLY", "CLOSED", "OTHER_CITY", "DIET+ALLERGEN"] as const;
type Cat = (typeof CATS)[number];

function pickList(cat: Cat, c: (typeof COMBOS)[number], city: string): Dish[] {
  const w = whoOf(c, city);
  return dishes.filter((d) => {
    const r = restaurantById.get(d.restaurant_id)!;
    const inCity = r.city === city;
    const dOk = dietOk(w.diet, d), aOk = allergenOk(w.allergens, d);
    switch (cat) {
      case "ALLOWED": return inCity && r.is_open && dOk && aOk;
      case "DIET_ONLY": return inCity && r.is_open && !dOk && aOk;
      case "ALLERGEN_ONLY": return inCity && r.is_open && dOk && !aOk;
      case "CLOSED": return inCity && !r.is_open && dOk && aOk;
      case "OTHER_CITY": return !inCity;
      case "DIET+ALLERGEN": return inCity && r.is_open && !dOk && !aOk;
    }
  });
}
const hash = (n: number) => { let x = (n * 2654435761) >>> 0; x ^= x >>> 15; return x >>> 0; };

interface Task { combo: number; city: string; u: number }
const tasks: Task[] = [];
for (const c of COMBOS) CITIES.forEach((city, k) => tasks.push({ combo: c.idx, city, u: c.idx * 6 + k }));
const mine = tasks.filter((_, k) => k % cn === ci);
console.log(`cart: ${tasks.length} users, chunk ${ci}/${cn} = ${mine.length} users x 2 calls`);

const cov = await runTasks("add_to_cart", mine, 2, 3000, async (t) => {
  const c = COMBOS[t.combo]!;
  const w = whoOf(c, t.city);
  const m = await makeUser(c, t.city);
  for (let j = 0; j < 2; j++) {
    let cat = CATS[(t.u * 2 + j) % 6]!;
    let list = pickList(cat, c, t.city);
    for (let tries = 0; list.length === 0 && tries < 6; tries++) { cat = CATS[(CATS.indexOf(cat) + 1) % 6]!; list = pickList(cat, c, t.city); }
    const d = list[hash(t.u * 31 + j + 7) % list.length]!;
    const rs = reasons(w, d);
    const res = await m.call("add_to_cart", { dish_id: d.id, quantity: 1, replace_cart: true });
    R.ms("add_to_cart", res.ms);
    R.inc(`cart_calls:${cat}`);
    R.inc(`cart_calls_city:${t.city}`);
    const ctx = { combo: c.label, city: t.city, cat, dish: d.id, rest: d.restaurant_id, applicable: rs };
    const wantAccept = rs.length === 0;
    if (res.ok) {
      const unsafe = rs.includes("ALLERGEN_CONFLICT") || rs.includes("DIET_CONFLICT");
      R.rec("cart_safety_verdict", wantAccept, { ...ctx, sev: unsafe ? "CRITICAL_unsafe_dish_accepted" : "HIGH_rule_broken_accepted", got: "accepted" });
      if (!wantAccept) R.inc(unsafe ? "cart_UNSAFE_ACCEPTED" : "cart_closed_or_city_accepted");
      if (wantAccept) {
        const items: any[] = res.out?.items ?? [];
        R.rec("cart_accepted_content", items.length === 1 && items[0].dish_id === d.id && items[0].qty === 1 && res.out?.restaurant?.restaurant_id === d.restaurant_id,
          { ...ctx, items: items.map((i) => ({ id: i.dish_id, qty: i.qty })), rest: res.out?.restaurant });
      }
    } else {
      const code = res.code;
      R.rec("cart_safety_verdict", !wantAccept, { ...ctx, sev: "HIGH_over_block", got: code, msg: res.message.slice(0, 160) });
      if (wantAccept) R.inc("cart_over_block");
      if (!wantAccept) {
        R.rec("cart_error_code_priority", code === rs[0], { ...ctx, want: rs[0], got: code });
        R.rec("cart_error_code_in_applicable_set", (rs as string[]).includes(code), { ...ctx, got: code });
        R.inc(`cart_codeobs:[${rs.join("+")}]=>${code}`);
        R.rec("cart_error_has_message", /\S/.test(res.message) && res.message.length > 30, { ...ctx, msg: res.message });
      }
    }
  }
  await m.close();
}, budget);
R.inc("cart_users_planned", cov.planned); R.inc("cart_users_executed", cov.executed);
R.save(`cart-${ci}of${cn}.json`);
console.log(JSON.stringify(Object.fromEntries(Object.entries(R.checks).map(([k, v]) => [k, `${v.passed}/${v.combinations}`]))));
