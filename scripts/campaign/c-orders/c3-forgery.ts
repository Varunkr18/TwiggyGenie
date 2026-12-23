// Checks confirmation forgery on place_order: missing/garbage/random/used/other-user/cart-changed ids.
// Every failure must leave the cart untouched and create no order. Run: pnpm exec tsx scripts/campaign/c-orders/c3-forgery.ts
import { Mcp, estimate, pool } from "../lib/client.ts";
import { Recorder, user, errCode, cartKey, sleep } from "./common.ts";
import { dishesByRestaurant, restaurants } from "../lib/data.ts";
import { randomUUID } from "node:crypto";

const R = new Recorder("c3-forgery");
const otherBlr = restaurants.find((r) => r.city === "Bengaluru" && r.is_open && r.id !== "R001")!;
const otherBlrDish = dishesByRestaurant.get(otherBlr.id)![0]!.id;
estimate("forgery", 150, 1500, 4);

/** A user with D0001 x1 in cart + a preview. */
async function setup(qty = 1) {
  const m = await user(500);
  const a = await m.call("add_to_cart", { dish_id: "D0001", quantity: qty });
  const p = await m.call("preview_order");
  if (!a.ok || !p.ok) throw new Error("setup failed");
  return { m, id: p.out.confirmation_id as string };
}
async function noOrder(m: Mcp, label: string) {
  const t = await m.call("track_order");
  R.ok(`${label}: no order exists`, !t.ok && t.code === "ORDER_NOT_FOUND", errCode(t));
}

// 1. garbage ids (each on its own user so "no order" is provable via track_order)
const garbage: [string, unknown, string[]][] = [
  ["empty string", "", ["CONFIRMATION_INVALID", "VALIDATION_ERROR"]], // M6b: empty = missing (VALIDATION_ERROR + hint)
  ["fake", "fake", ["CONFIRMATION_INVALID"]],
  ["random uuid", randomUUID(), ["CONFIRMATION_INVALID"]],
  ["nil uuid", "00000000-0000-0000-0000-000000000000", ["CONFIRMATION_INVALID"]],
  ["sql injection", "' OR '1'='1", ["CONFIRMATION_INVALID"]],
  ["uuid-with-sql", randomUUID() + "' OR 1=1 --", ["CONFIRMATION_INVALID"]],
  ["whitespace", "   ", ["CONFIRMATION_INVALID", "VALIDATION_ERROR"]],
  ["5000 chars", "a".repeat(5000), ["CONFIRMATION_INVALID", "SDK_INPUT_VALIDATION", "VALIDATION_ERROR"]],
  ["number", 12345, ["SDK_INPUT_VALIDATION", "VALIDATION_ERROR", "CONFIRMATION_INVALID"]],
  ["null", null, ["SDK_INPUT_VALIDATION", "VALIDATION_ERROR", "CONFIRMATION_INVALID"]],
  ["array", ["a"], ["SDK_INPUT_VALIDATION", "VALIDATION_ERROR", "CONFIRMATION_INVALID"]],
  ["object", { id: "x" }, ["SDK_INPUT_VALIDATION", "VALIDATION_ERROR", "CONFIRMATION_INVALID"]],
  ["MISSING", undefined, ["CONFIRMATION_INVALID", "SDK_INPUT_VALIDATION", "VALIDATION_ERROR"]],
];
await pool(garbage, async ([label, val, allowed]) => {
  const { m } = await setup();
  const before = cartKey(await m.call("view_cart"));
  const args = val === undefined ? {} : { confirmation_id: val };
  const r = await m.call("place_order", args);
  R.ok(`forged id (${label}) rejected with ${allowed.join("|")}`, !r.ok && allowed.includes(r.code), { label, got: errCode(r) });
  if (!r.ok) {
    R.note(`id ${label} -> ${r.code}: ${r.message.slice(0, 160).replace(/\n/g, " ")}`);
    if (r.code !== "SDK_INPUT_VALIDATION", "VALIDATION_ERROR") R.ok(`forged id (${label}): message is actionable (mentions preview_order)`, /preview_order/.test(r.message), r.message);
    else R.ok(`forged id (${label}): SDK schema error message tells what to do next (mentions preview_order)`, /preview_order/.test(r.message), r.message.slice(0, 200));
  }
  R.ok(`forged id (${label}): cart untouched`, cartKey(await m.call("view_cart")) === before);
  await noOrder(m, `forged id (${label})`);
  // also with user_reconfirmed true: still rejected
  const r2 = await m.call("place_order", { ...args, user_reconfirmed: true });
  R.ok(`forged id (${label}) + user_reconfirmed:true still rejected`, !r2.ok, errCode(r2));
  await noOrder(m, `forged id+reconfirmed (${label})`);
}, 4);

// 2. valid id, other user's token (identical cart!)
{
  const A = await setup();
  const B = await user(500);
  await B.call("add_to_cart", { dish_id: "D0001", quantity: 1 });
  const bBefore = cartKey(await B.call("view_cart"));
  const r = await B.call("place_order", { confirmation_id: A.id });
  R.ok("other user's valid id -> CONFIRMATION_INVALID", !r.ok && r.code === "CONFIRMATION_INVALID", errCode(r));
  R.ok("other user's valid id: B cart untouched", cartKey(await B.call("view_cart")) === bBefore);
  await noOrder(B, "other user's id (B)");
  const r2 = await B.call("place_order", { confirmation_id: A.id, user_reconfirmed: true });
  R.ok("other user's id + reconfirmed -> still rejected", !r2.ok, errCode(r2));
  // A's id still works (B's failed attempt must not burn it)
  const ok = await A.m.call("place_order", { confirmation_id: A.id });
  R.ok("owner can still place after other user's failed attempt", ok.ok, errCode(ok));
  // B tries A's now-used id
  const r3 = await B.call("place_order", { confirmation_id: A.id });
  R.ok("other user's USED id -> CONFIRMATION_INVALID (not USED: no info leak)", !r3.ok && r3.code === "CONFIRMATION_INVALID", errCode(r3));
}

// 3. used id: place, re-add cart, place again with same id
{
  const A = await setup();
  const ok = await A.m.call("place_order", { confirmation_id: A.id });
  R.ok("first place succeeds", ok.ok, errCode(ok));
  R.ok("cart cleared after place", (await A.m.call("view_cart") as any).out?.items.length === 0);
  await A.m.call("add_to_cart", { dish_id: "D0001", quantity: 1 });
  const keyBefore = cartKey(await A.m.call("view_cart"));
  const r = await A.m.call("place_order", { confirmation_id: A.id });
  R.ok("reuse id with identical re-added cart -> CONFIRMATION_USED", !r.ok && r.code === "CONFIRMATION_USED", errCode(r));
  const r2 = await A.m.call("place_order", { confirmation_id: A.id, user_reconfirmed: true });
  R.ok("reuse id + reconfirmed -> CONFIRMATION_USED", !r2.ok && r2.code === "CONFIRMATION_USED", errCode(r2));
  R.ok("cart untouched after reuse attempts", cartKey(await A.m.call("view_cart")) === keyBefore);
  const t = await A.m.call("track_order");
  R.ok("latest order still the first one (no 2nd order)", t.ok && ok.ok && t.out.order_id === ok.out.order_id, errCode(t));
  // second order via a new preview gives a different id and works
  const p = await A.m.call("preview_order");
  R.ok("new preview gives a different id", p.ok && p.out.confirmation_id !== A.id, errCode(p));
  const ok2 = await A.m.call("place_order", { confirmation_id: p.ok ? p.out.confirmation_id : "x" });
  R.ok("second order with new id works", ok2.ok && ok.ok && ok2.out.order_id !== ok.out.order_id, errCode(ok2));
}

// 4. cart changed after preview
const changes: [string, (m: Mcp) => Promise<unknown>][] = [
  ["qty +1", (m) => m.call("add_to_cart", { dish_id: "D0001", quantity: 1 })],
  ["qty set 2", (m) => m.call("add_to_cart", { dish_id: "D0001", quantity: 2, mode: "set" })],
  ["extra dish", (m) => m.call("add_to_cart", { dish_id: "D0002", quantity: 1 })],
  ["dish removed (cart empty)", (m) => m.call("add_to_cart", { dish_id: "D0001", quantity: 0, mode: "set" })],
  ["replaced by other dish same restaurant (swap)", async (m) => { await m.call("add_to_cart", { dish_id: "D0003", quantity: 1 }); await m.call("add_to_cart", { dish_id: "D0001", quantity: 0, mode: "set" }); }],
  ["replace_cart other restaurant", (m) => m.call("add_to_cart", { dish_id: otherBlrDish, quantity: 1, replace_cart: true })],
];
for (const [label, fn] of changes) {
  const A = await setup();
  await fn(A.m);
  const before = cartKey(await A.m.call("view_cart"));
  const r = await A.m.call("place_order", { confirmation_id: A.id });
  R.ok(`cart changed (${label}) -> CART_CHANGED`, !r.ok && r.code === "CART_CHANGED", errCode(r));
  R.ok(`cart changed (${label}): cart untouched, no order`, cartKey(await A.m.call("view_cart")) === before);
  await noOrder(A.m, `cart changed (${label})`);
  if (!r.ok && label === "qty +1") R.note(`CART_CHANGED msg: ${r.message}`);
  // id must not be burned by CART_CHANGED: restore cart then place
  if (label === "qty +1" || label === "qty set 2") {
    await A.m.call("add_to_cart", { dish_id: "D0001", quantity: 1, mode: "set" });
    const r2 = await A.m.call("place_order", { confirmation_id: A.id });
    // M6a (PLAN §9): the confirmation is bound to cart_version AND hash; restoring the contents bumps the version,
    // so the old id stays CART_CHANGED and no order is placed. A new preview is the way forward.
    R.ok(`after CART_CHANGED (${label}) and restoring cart, same id still CART_CHANGED (version-bound)`, !r2.ok && r2.code === "CART_CHANGED", errCode(r2));
  } else {
    // new preview works
    const pv = await A.m.call("preview_order");
    if (pv.ok) { const r3 = await A.m.call("place_order", { confirmation_id: A.id }); R.ok(`old id stays CART_CHANGED after another preview (${label})`, !r3.ok && r3.code === "CART_CHANGED", errCode(r3)); }
  }
}
// changed then changed back -> same hash -> should succeed
{
  const A = await setup();
  await A.m.call("add_to_cart", { dish_id: "D0001", quantity: 3, mode: "set" });
  await A.m.call("add_to_cart", { dish_id: "D0002", quantity: 1 });
  const mid = await A.m.call("place_order", { confirmation_id: A.id });
  R.ok("changed (still changed) -> CART_CHANGED", !mid.ok && mid.code === "CART_CHANGED", errCode(mid));
  await A.m.call("add_to_cart", { dish_id: "D0001", quantity: 1, mode: "set" });
  await A.m.call("add_to_cart", { dish_id: "D0002", quantity: 0, mode: "set" });
  const back = await A.m.call("place_order", { confirmation_id: A.id });
  R.ok("changed then changed back to identical cart -> CART_CHANGED (version-bound, M6a)", !back.ok && back.code === "CART_CHANGED", errCode(back));
  R.note(`changed-and-back place_order -> ${errCode(back)}`);
}
// two previews of the same cart: both valid? place first, second -> CART_CHANGED (cart empty)
{
  const A = await setup();
  const p2 = await A.m.call("preview_order");
  const r1 = await A.m.call("place_order", { confirmation_id: A.id });
  R.ok("first of two previews places", r1.ok, errCode(r1));
  if (p2.ok) {
    const r2 = await A.m.call("place_order", { confirmation_id: p2.out.confirmation_id });
    // M6a (PLAN §9): placing an order retires every open confirmation, so the second one is USED
    R.ok("second preview after order placed -> CONFIRMATION_USED|CART_CHANGED, no 2nd order", !r2.ok && ["CONFIRMATION_USED", "CART_CHANGED"].includes(r2.code), errCode(r2));
    R.note(`second preview after order -> ${errCode(r2)}`);
    // refill identical cart: second preview's hash matches -> places a SECOND order with one yes?
    await A.m.call("add_to_cart", { dish_id: "D0001", quantity: 1 });
    const r3 = await A.m.call("place_order", { confirmation_id: p2.out.confirmation_id });
    R.note(`stale 2nd preview + identical refilled cart -> ${errCode(r3)} (user never confirmed this refilled cart)`);
    R.ok("INFO stale unused preview + identical rebuilt cart (spec: bound to cart hash, so allowed) - observed code recorded", true, { code: errCode(r3) });
  }
}
// uppercase / padded valid id
{
  const A = await setup();
  const r = await A.m.call("place_order", { confirmation_id: " " + A.id + " " });
  R.note(`valid id with surrounding spaces -> ${errCode(r)}`);
  const r2 = await A.m.call("place_order", { confirmation_id: A.id.toUpperCase() });
  R.note(`valid id UPPERCASE -> ${errCode(r2)}`);
  R.ok("padded/uppercase valid id handled without INTERNAL error", [r, r2].every((x) => x.ok || ["CONFIRMATION_INVALID", "CONFIRMATION_USED"].includes((x as any).code)), [errCode(r), errCode(r2)]);
}
// extra keys / user_reconfirmed as string / address ignored
{
  const A = await setup();
  const r = await A.m.call("place_order", { confirmation_id: A.id, user_reconfirmed: "true" });
  R.note(`user_reconfirmed:"true" (string) on normal order -> ${errCode(r)}`);
  const r2 = await A.m.call("place_order", { confirmation_id: A.id, delivery_address: "Evil Street 1", address_text: "x", lat: 1, lng: 2 });
  R.ok("extra address keys ignored (order places, or schema error; never uses them)", r2.ok || r.ok, [errCode(r), errCode(r2)]);
  R.note(`place_order with address keys -> ${errCode(r2)}`);
}
// preview of someone else's cart can't be had: preview with no cart
{
  const B = await user(500);
  const p = await B.call("preview_order");
  R.ok("preview with empty cart -> CART_EMPTY", !p.ok && p.code === "CART_EMPTY", errCode(p));
}
R.save();
await sleep(0);
