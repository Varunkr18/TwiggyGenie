// Concurrency bursts (10 parallel calls): place_order with one id, add_to_cart past the 20 cap, multi-restaurant race.
// Run: pnpm exec tsx scripts/campaign/c-orders/c4-concurrency.ts
import { Mcp, estimate } from "../lib/client.ts";
import { dishesByRestaurant, restaurants } from "../lib/data.ts";
import { Recorder, user, errCode } from "./common.ts";

const R = new Recorder("c4-concurrency");
estimate("concurrency", 120, 1500, 8);
const conns = async (m: Mcp, n = 10) => Promise.all(Array.from({ length: n }, () => Mcp.connect(m.token)));
const tally = (os: any[]) => {
  const t: Record<string, number> = {};
  for (const o of os) t[errCode(o)] = (t[errCode(o)] ?? 0) + 1;
  return t;
};

// A. 10 parallel place_order, same valid id (3 rounds, fresh users)
for (let round = 0; round < 3; round++) {
  const m = await user(500);
  await m.call("add_to_cart", { dish_id: "D0001", quantity: 1 });
  const p = await m.call("preview_order");
  if (!p.ok) { R.ok("setup", false); continue; }
  const cs = await conns(m);
  const res = await Promise.all(cs.map((c) => c.call("place_order", { confirmation_id: p.out.confirmation_id })));
  const t = tally(res);
  R.note(`place burst round ${round}: ${JSON.stringify(t)}`);
  R.ok("10 parallel place_order same id: exactly 1 success", t.OK === 1, t);
  R.ok("10 parallel place_order same id: other 9 are CONFIRMATION_USED", (t.CONFIRMATION_USED ?? 0) === 9, t);
  const oks = res.filter((r) => r.ok) as any[];
  const t2 = await m.call("track_order");
  R.ok("track_order latest = the single winner", t2.ok && oks.length === 1 && t2.out.order_id === oks[0].out.order_id, errCode(t2));
  R.ok("cart empty after burst", (await m.call("view_cart") as any).out?.items.length === 0);
  // one order only: cancel the winner, then latest must still be CANCELLED same id (no hidden second order)
  if (oks[0]) {
    await m.call("cancel_order", { order_id: oks[0].out.order_id });
    const t3 = await m.call("track_order");
    R.ok("no hidden second order (latest after cancel is the same cancelled order)", t3.ok && t3.out.order_id === oks[0].out.order_id && t3.out.status === "CANCELLED", t3.ok ? t3.out : errCode(t3));
  }
  await Promise.all(cs.map((c) => c.close()));
}
// A2. burst with 10 DIFFERENT valid previews of the same cart (all hashes equal): at most 1 order for the cart
{
  const m = await user(500);
  await m.call("add_to_cart", { dish_id: "D0001", quantity: 1 });
  const ps = await Promise.all(Array.from({ length: 6 }, () => m.call("preview_order")));
  const ids = ps.filter((p) => p.ok).map((p: any) => p.out.confirmation_id);
  const cs = await conns(m, ids.length);
  const res = await Promise.all(ids.map((id, i) => cs[i]!.call("place_order", { confirmation_id: id })));
  const t = tally(res);
  R.note(`6 previews, 6 parallel places (different ids, same cart): ${JSON.stringify(t)}`);
  R.ok("6 distinct previews of one cart placed in parallel: exactly 1 order (cart consumed once)", t.OK === 1, t);
  // M6a (PLAN §9): the winning order retires all open confirmations, so losers get CONFIRMATION_USED (or CART_CHANGED)
  R.ok("losers got CONFIRMATION_USED|CART_CHANGED", (t.CART_CHANGED ?? 0) + (t.CONFIRMATION_USED ?? 0) === 5, t);
  await Promise.all(cs.map((c) => c.close()));
}

// B. 10 parallel add_to_cart qty 1 from qty 15 -> max 5 succeed
async function addBurst(start: number, label: string) {
  const m = await user(500);
  await m.call("add_to_cart", { dish_id: "D0001", quantity: start, mode: "set" });
  const cs = await conns(m);
  const res = await Promise.all(cs.map((c) => c.call("add_to_cart", { dish_id: "D0001", quantity: 1 })));
  const t = tally(res);
  const v = await m.call("view_cart");
  const qty = v.ok ? (v.out.items.find((i: any) => i.dish_id === "D0001")?.qty ?? 0) : -1;
  R.note(`add burst ${label}: ${JSON.stringify(t)} final qty ${qty}`);
  R.ok(`add burst ${label}: final qty never > 20`, qty <= 20, { t, qty });
  const want = Math.min(10, 20 - start);
  R.ok(`add burst ${label}: successes == ${want}, rest INVALID_QUANTITY`, (t.OK ?? 0) === want && (t.INVALID_QUANTITY ?? 0) === 10 - want, { t, qty });
  R.ok(`add burst ${label}: view_cart qty == start + successes (no lost updates)`, qty === start + (t.OK ?? 0), { t, qty });
  // the returned carts must be consistent: max qty seen in OK responses <= 20
  const seen = res.filter((r) => r.ok).map((r: any) => r.out.items.find((i: any) => i.dish_id === "D0001")?.qty);
  R.note(`add burst ${label}: qty in each OK response = ${JSON.stringify(seen)} (final ${qty}); distinct=${new Set(seen).size === seen.length}`);
  R.ok(`add burst ${label}: every response qty within [start+1, final]`, seen.every((q: number) => q >= start + 1 && q <= qty), { seen, qty });
  await Promise.all(cs.map((c) => c.close()));
}
for (let i = 0; i < 3; i++) await addBurst(15, `15->20 r${i}`);
await addBurst(19, "19->20");
await addBurst(0 + 1, "1->11 (all fit)");

// C. race across two restaurants, no replace_cart: only one restaurant may end up in the cart
for (let round = 0; round < 2; round++) {
  const m = await user(500);
  const rs = restaurants.filter((r) => r.city === "Bengaluru" && r.is_open).slice(0, 2);
  const dA = dishesByRestaurant.get(rs[0]!.id)![0]!.id, dB = dishesByRestaurant.get(rs[1]!.id)![0]!.id;
  const cs = await conns(m);
  const res = await Promise.all(cs.map((c, i) => c.call("add_to_cart", { dish_id: i % 2 ? dA : dB, quantity: 1 })));
  const t = tally(res);
  const v = await m.call("view_cart");
  const restIds = v.ok ? new Set(v.out.items.map((i: any) => (i.dish_id === dA ? rs[0]!.id : rs[1]!.id))) : new Set();
  R.note(`restaurant race round ${round}: ${JSON.stringify(t)} cart restaurants ${[...restIds]}`);
  R.ok("restaurant race: cart holds one restaurant only", restIds.size === 1, { t, restIds: [...restIds] });
  const total = v.ok ? v.out.items.reduce((s: number, i: any) => s + i.qty, 0) : -1;
  R.ok("restaurant race: qty == number of successes", total === (t.OK ?? 0), { t, total });
  R.ok("restaurant race: losers are MULTI_RESTAURANT_CART", (t.OK ?? 0) + (t.MULTI_RESTAURANT_CART ?? 0) === 10, t);
  const p = await m.call("preview_order");
  R.ok("restaurant race: cart previews fine afterwards", p.ok, errCode(p));
  await Promise.all(cs.map((c) => c.close()));
}

// D. parallel cancel x10 of one order: all CANCELLED (idempotent), cancelled_at stable
{
  const m = await user(500);
  await m.call("add_to_cart", { dish_id: "D0001" });
  const p = await m.call("preview_order");
  const pl = await m.call("place_order", { confirmation_id: (p as any).out.confirmation_id });
  const cs = await conns(m);
  const res = await Promise.all(cs.map((c) => c.call("cancel_order", { order_id: (pl as any).out.order_id })));
  const t = tally(res);
  R.note(`cancel burst: ${JSON.stringify(t)}`);
  R.ok("10 parallel cancels: 10 x OK CANCELLED or (timing) CANNOT_CANCEL only if past 6s", (t.OK ?? 0) === 10 || (t.OK ?? 0) + (t.CANNOT_CANCEL ?? 0) === 10, t);
  await Promise.all(cs.map((c) => c.close()));
}

// E. place_order racing a cart edit: add burst parallel with place; final state must be consistent
{
  const m = await user(500);
  await m.call("add_to_cart", { dish_id: "D0001", quantity: 1 });
  const p = await m.call("preview_order");
  const [a, b] = await Promise.all([
    Mcp.connect(m.token).then((c) => c.call("place_order", { confirmation_id: (p as any).out.confirmation_id })),
    Mcp.connect(m.token).then((c) => c.call("add_to_cart", { dish_id: "D0001", quantity: 1 })),
  ]);
  const t = await m.call("track_order");
  const v = await m.call("view_cart") as any;
  R.note(`place vs add race: place=${errCode(a)} add=${errCode(b)} order=${t.ok ? t.out.items[0].qty : "none"} cart qty=${v.out?.items[0]?.qty ?? 0}`);
  // consistent outcomes: (order qty1, cart qty 1 [add after place]) | (CART_CHANGED, no order, cart qty 2) | (order qty 2 impossible: preview was qty1)
  const orderQty = t.ok ? t.out.items[0].qty : 0;
  R.ok("place vs add race: order never contains qty 2 (unconfirmed cart)", orderQty !== 2, { orderQty });
}
R.save();
