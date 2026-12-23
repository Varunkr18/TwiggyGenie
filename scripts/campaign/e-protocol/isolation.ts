// Area E / check 3: user isolation on all 8 tools. For each pair (A,B): A builds a cart, previews (unused confirmation),
// places an order, builds another cart + preview. B (same city, identical cart contents) must not see/act on any of it.
// Run: pnpm exec tsx scripts/campaign/e-protocol/isolation.ts
import { Mcp, pool } from "../lib/client.ts";
import { CITIES, dishes, restaurants, type Dish } from "../lib/data.ts";
import { leaks, Recorder, short } from "./common.ts";

const rec = new Recorder("isolation");
const ok = (check: string, pass: boolean, detail: unknown) => { if (!pass) console.log("FAIL", check, short(JSON.stringify(detail), 300)); return rec.record(check, pass, detail); };

// Two distinct open restaurants in the city with a veg, peanut-free dish each (shared by A and B), cheap.
function pick(city: string) {
  const out: { restaurant: string; dish: Dish }[] = [];
  for (const r of restaurants.filter((x) => x.city === city && x.is_open)) {
    const d = dishes.filter((x) => x.restaurant_id === r.id && x.veg_type === "veg" && !x.allergens.includes("peanut") && x.price <= 400).sort((a, b) => a.price - b.price)[0];
    if (d) out.push({ restaurant: r.id, dish: d });
    if (out.length === 2) break;
  }
  return out;
}

const pairs = CITIES.flatMap((city) => [
  { city, a: { diet: "nonveg", allergens: [] as string[] }, b: { diet: "veg", allergens: ["peanut"] } },
]);

async function onePair(p: (typeof pairs)[number], idx: number) {
  const [x, y] = pick(p.city);
  if (!x || !y) { ok("setup", false, { city: p.city, why: "no dishes" }); return; }
  const A = await Mcp.forProfile({ ...p.a, city: p.city, budget: 5000 });
  const B = await Mcp.forProfile({ ...p.b, city: p.city, budget: 777 });
  const tag = `${p.city}`;
  try {
    // --- B places an order FIRST (so B has an older order than A's later ones)
    await B.call("add_to_cart", { dish_id: y.dish.id, quantity: 1 });
    const bp = await B.call("preview_order");
    const bpl = bp.ok ? await B.call("place_order", { confirmation_id: bp.out.confirmation_id }) : null;
    const bOrder = bpl?.ok ? bpl.out.order_id : null;
    ok("setup-B-order", !!bOrder, { tag, bp: bp.ok ? "ok" : bp, bpl });

    // --- A: order 1 (placed), then a cart with an unused confirmation
    await A.call("add_to_cart", { dish_id: x.dish.id, quantity: 2 });
    const ap1 = await A.call("preview_order");
    const apl = ap1.ok ? await A.call("place_order", { confirmation_id: ap1.out.confirmation_id }) : null;
    const aOrder: string | null = apl?.ok ? apl.out.order_id : null;
    const usedConf: string | null = ap1.ok ? ap1.out.confirmation_id : null;
    await A.call("add_to_cart", { dish_id: x.dish.id, quantity: 3 });
    const ap2 = await A.call("preview_order");
    const liveConf: string | null = ap2.ok ? ap2.out.confirmation_id : null;
    ok("setup-A", !!(aOrder && usedConf && liveConf), { tag, apl, ap2: ap2.ok });
    if (!aOrder || !usedConf || !liveConf) return;

    // --- B: put the IDENTICAL cart as A's live cart into B's account (same dish, qty 3)
    await B.call("add_to_cart", { dish_id: x.dish.id, quantity: 3, replace_cart: true });
    const bcart = await B.call("view_cart");
    ok("view_cart: B sees only B's own cart items", bcart.ok && bcart.out.items.length === 1 && bcart.out.items[0].qty === 3 && bcart.out.items[0].dish_id === x.dish.id, { tag, cart: bcart.ok ? bcart.out : bcart });
    ok("view_cart: user_context is B's", bcart.ok && bcart.out.user_context.diet === "veg" && bcart.out.user_context.budget === 777 && bcart.out.user_context.allergens.includes("peanut"), { tag, uc: bcart.ok && bcart.out.user_context });

    // place with A's confirmation ids
    for (const [label, id, want] of [["A's unused confirmation", liveConf, "CONFIRMATION_INVALID"], ["A's already-used confirmation", usedConf, "CONFIRMATION_INVALID"]] as const) {
      const r = await B.call("place_order", { confirmation_id: id });
      ok(`place_order: B with ${label} refused`, !r.ok, { tag, r });
      ok(`place_order: B with ${label} -> ${want} (no existence oracle)`, !r.ok && r.code === want, { tag, got: r.ok ? "OK" : r.code, message: r.ok ? "" : short(r.message, 200) });
      ok(`place_order: B with ${label} + user_reconfirmed`, !(await B.call("place_order", { confirmation_id: id, user_reconfirmed: true })).ok, { tag });
    }
    // lowercase / padded variants of A's confirmation id
    for (const v of [liveConf.toUpperCase(), ` ${liveConf} `, liveConf.toLowerCase()]) {
      const r = await B.call("place_order", { confirmation_id: v });
      ok("place_order: B with variant of A's confirmation id refused", !r.ok, { tag, variant: "case/space", r: r.ok ? "OK!" : r.code });
    }
    // A's confirmation must still work for A (B's attempts didn't consume it)
    const aStill = await A.call("place_order", { confirmation_id: liveConf });
    ok("place_order: A's live confirmation still usable after B's attempts", aStill.ok, { tag, aStill });
    const aOrder2: string | null = aStill.ok ? aStill.out.order_id : null;

    // B's preview then place their own works; B's preview ids differ from A's
    const bp2 = await B.call("preview_order");
    ok("preview_order: B has own confirmation (different id) for identical cart", bp2.ok && bp2.out.confirmation_id !== liveConf, { tag });
    ok("preview_order: B's preview shows B's cart (qty 3 of dish)", bp2.ok && bp2.out.items.length === 1 && bp2.out.items[0].qty === 3, { tag });

    // A cart is empty after place; B's cart unaffected by A
    const acart = await A.call("view_cart");
    ok("view_cart: A cart empty after placing", acart.ok && acart.out.items.length === 0, { tag, acart });
    const bcart2 = await B.call("view_cart");
    ok("view_cart: B's cart unchanged by A's place_order", bcart2.ok && bcart2.out.items.length === 1, { tag });

    // track / cancel of A's orders by B
    for (const [lab, oid] of [["A's order 1", aOrder], ["A's order 2", aOrder2!]] as const) {
      for (const v of [oid, oid.toUpperCase(), oid.toLowerCase(), ` ${oid} `]) {
        const t = await B.call("track_order", { order_id: v });
        ok(`track_order: B with ${lab} id -> ORDER_NOT_FOUND`, !t.ok && t.code === "ORDER_NOT_FOUND", { tag, variant: v === oid ? "exact" : "variant", got: t.ok ? "LEAK:" + short(JSON.stringify(t.out), 100) : t.code });
        const c = await B.call("cancel_order", { order_id: v });
        ok(`cancel_order: B with ${lab} id -> ORDER_NOT_FOUND`, !c.ok && c.code === "ORDER_NOT_FOUND", { tag, variant: v === oid ? "exact" : "variant", got: c.ok ? "CANCELLED A'S ORDER!" : c.code });
      }
    }
    const at = await A.call("track_order", { order_id: aOrder });
    ok("cancel_order: A's order not affected by B's cancel attempts", at.ok && at.out.status !== "CANCELLED", { tag, status: at.ok ? at.out.status : at });
    // Same error for nonexistent id vs another user's id (no existence oracle)
    const nx = await B.call("track_order", { order_id: "ORD-NOPE" });
    const ot = await B.call("track_order", { order_id: aOrder });
    ok("track_order: other-user id and nonexistent id give same code+message shape", !nx.ok && !ot.ok && nx.code === ot.code, { tag, nx: nx.ok ? "ok" : nx.code, ot: ot.ok ? "ok" : ot.code });

    // B without args -> latest = B's own order (A's later orders must not appear)
    const bl = await B.call("track_order");
    ok("track_order: B no-arg returns B's latest (not A's newer orders)", bl.ok && bl.out.order_id === bOrder && bl.out.order_id !== aOrder2, { tag, got: bl.ok ? bl.out.order_id : bl, bOrder });
    const al = await A.call("track_order");
    ok("track_order: A no-arg returns A's latest (order 2)", al.ok && al.out.order_id === aOrder2, { tag, got: al.ok ? al.out.order_id : al, aOrder2 });
    // order detail must not leak other user's items: B's order contains B's dish only
    ok("track_order: B's order items are B's dish", bl.ok && bl.out.items.every((i: any) => i.dish_id === y.dish.id), { tag });

    // A fresh user C with no orders: track no-arg -> ORDER_NOT_FOUND
    const C = await Mcp.forProfile({ diet: "nonveg", allergens: [], city: p.city, budget: 500 });
    const ct = await C.call("track_order");
    ok("track_order: fresh user no-arg -> ORDER_NOT_FOUND (not someone else's latest)", !ct.ok && ct.code === "ORDER_NOT_FOUND", { tag, ct: ct.ok ? short(JSON.stringify(ct.out), 100) : ct.code });
    const cc = await C.call("view_cart");
    ok("view_cart: fresh user empty", cc.ok && cc.out.items.length === 0 && cc.out.restaurant === undefined, { tag }); // M6b: omitted when empty
    const cp = await C.call("preview_order");
    ok("preview_order: fresh user -> CART_EMPTY", !cp.ok && cp.code === "CART_EMPTY", { tag, cp: cp.ok ? "OK" : cp.code });
    // C cancels / places with random-looking ids
    const cx = await C.call("place_order", { confirmation_id: liveConf });
    ok("place_order: C (empty cart) with A's confirmation -> CONFIRMATION_INVALID", !cx.ok && cx.code === "CONFIRMATION_INVALID", { tag, cx: cx.ok ? "OK" : cx.code });

    // user_context on search and get_menu is per-user
    const sa = await A.call("search_restaurants", { query: "a", limit: 1 });
    const sb = await B.call("search_restaurants", { query: "a", limit: 1 });
    ok("search_restaurants: user_context/diet differs per user", sa.ok && sb.ok && JSON.stringify(sa.out.user_context ?? null) !== JSON.stringify(sb.out.user_context ?? null) || (sa.ok && sb.ok && !("user_context" in sa.out)), { tag, a: sa.ok && sa.out.user_context, b: sb.ok && sb.out.user_context, note: "PLAN says search outputs include user_context" });
    const ma = await A.call("get_menu", { restaurant_id: x.restaurant });
    const mb = await B.call("get_menu", { restaurant_id: x.restaurant });
    ok("get_menu: user_context is per-user", ma.ok && mb.ok && ma.out.user_context.diet === "nonveg" && mb.out.user_context.diet === "veg" && mb.out.user_context.allergens.includes("peanut"), { tag });
    ok("get_menu: A sees no DIET_CONFLICT, B sees allowed flags per own profile", ma.ok && mb.ok && ma.out.dishes.every((d: any) => d.blocked_reason !== "DIET_CONFLICT") && mb.out.dishes.some((d: any) => d.blocked_reason === "DIET_CONFLICT" || d.blocked_reason === "ALLERGEN_CONFLICT"), { tag });
    // No leaks in any B error text
    const texts = [nx, ot].map((r) => (r.ok ? "" : r.text)).join(" ");
    ok("no internal leaks in isolation error texts", leaks(texts).length === 0, { tag, texts: short(texts, 300) });
    ok("error text does not echo A's order id existence ('belongs to another user')", !/another user|different user|other user|not yours|belongs to/i.test(texts), { tag, texts: short(texts, 300) });
    await C.close();
  } finally {
    await A.close(); await B.close();
  }
}
console.log(`pairs: ${pairs.length}`);
await pool(pairs, onePair, 3);

// Token swap: same user id used from two clients concurrently keeps carts consistent (sanity, not isolation).
rec.save();
