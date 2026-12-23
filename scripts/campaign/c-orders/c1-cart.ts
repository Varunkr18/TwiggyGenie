// Checks every cart path (add/set/remove, quantity edges, replace_cart, closed/other-city/unknown dish, view_cart, CART_EMPTY).
// Run: pnpm exec tsx scripts/campaign/c-orders/c1-cart.ts
import { Mcp, estimate } from "../lib/client.ts";
import { dishById, dishesByRestaurant, restaurantById, restaurants, cityCentre } from "../lib/data.ts";
import { Recorder, user, expectedEta, cartKey, errCode } from "./common.ts";

const R = new Recorder("c1-cart");
estimate("cart paths", 150, 1500, 1);
const price = (d: string) => dishById.get(d)!.price;

const m = await user(500);
const uc = { city: "Bengaluru", diet: "nonveg", allergens: [], budget: 500 };
const view = () => m.call("view_cart");

// --- empty cart
let v = await view();
R.ok("view_cart empty shape", v.ok && v.out.restaurant === undefined && v.out.items.length === 0 && v.out.subtotal === 0 && v.out.total === 0 && v.out.eta_minutes === undefined, v.ok ? v.out : v);
R.ok("view_cart user_context", v.ok && JSON.stringify(v.out.user_context) === JSON.stringify(uc), v.ok ? v.out.user_context : v);
let p = await m.call("preview_order");
R.ok("preview on empty cart -> CART_EMPTY", !p.ok && p.code === "CART_EMPTY", errCode(p));
let pl = await m.call("place_order", {});
R.ok("place_order on empty cart no id -> error, no order", !pl.ok, errCode(pl));
R.ok("track_order with no orders -> ORDER_NOT_FOUND", await m.call("track_order").then((o) => !o.ok && o.code === "ORDER_NOT_FOUND"));

// --- basic add / accumulate / set / remove
const check = (label: string, o: any, exp: { items: Record<string, number>; rest: string | null }) => {
  if (!o.ok) return R.ok(label, false, errCode(o));
  const items: Record<string, number> = {};
  let sub = 0;
  let linesOk = true;
  for (const i of o.out.items) {
    items[i.dish_id] = i.qty;
    sub += price(i.dish_id) * i.qty;
    if (i.unit_price !== price(i.dish_id) || i.line_total !== price(i.dish_id) * i.qty || i.name !== dishById.get(i.dish_id)!.name) linesOk = false;
  }
  const ids = Object.keys(exp.items);
  const eta = ids.length ? expectedEta(exp.rest!, ids) : null;
  const good =
    JSON.stringify(Object.entries(items).sort()) === JSON.stringify(Object.entries(exp.items).sort()) &&
    linesOk && o.out.subtotal === sub && o.out.total === sub &&
    (o.out.restaurant?.restaurant_id ?? null) === exp.rest &&
    (o.out.eta_minutes ?? null) === eta && Array.isArray(o.out.warnings);
  return R.ok(label, good, { got: o.out, exp, sub, eta });
};
let o = await m.call("add_to_cart", { dish_id: "D0001" });
check("add default qty 1", o, { items: { D0001: 1 }, rest: "R001" });
o = await m.call("add_to_cart", { dish_id: "D0001", quantity: 2 });
check("add again accumulates (1+2=3)", o, { items: { D0001: 3 }, rest: "R001" });
o = await m.call("add_to_cart", { dish_id: "D0002", quantity: 2 });
check("second dish same restaurant", o, { items: { D0001: 3, D0002: 2 }, rest: "R001" });
o = await m.call("add_to_cart", { dish_id: "D0001", quantity: 5, mode: "set" });
check("mode set overrides (5)", o, { items: { D0001: 5, D0002: 2 }, rest: "R001" });
check("view_cart matches", await view(), { items: { D0001: 5, D0002: 2 }, rest: "R001" });
// persistence through a new connection with same token
const m2 = await Mcp.connect(m.token);
check("cart persists across connections", await m2.call("view_cart"), { items: { D0001: 5, D0002: 2 }, rest: "R001" });
o = await m.call("add_to_cart", { dish_id: "D0002", quantity: 0, mode: "set" });
check("set 0 removes one dish", o, { items: { D0001: 5 }, rest: "R001" });
o = await m.call("add_to_cart", { dish_id: "D0001", quantity: 0, mode: "set" });
R.ok("set 0 on last dish empties cart (restaurant omitted)", o.ok && o.out.items.length === 0 && o.out.restaurant === undefined && o.out.total === 0 && o.out.eta_minutes === undefined, o.ok ? o.out : o);
o = await m.call("add_to_cart", { dish_id: "D0003", quantity: 0, mode: "set" });
R.note(`set 0 on dish not in empty cart -> ${errCode(o)}`);
R.ok("set 0 on absent dish does not crash (OK or rule code)", o.ok || ["DISH_NOT_FOUND", "INVALID_QUANTITY"].includes((o as any).code), errCode(o));

// --- quantity edges
await m.call("add_to_cart", { dish_id: "D0001", quantity: 2 });
const base = cartKey(await view());
const edges: [string, unknown, "add" | "set", string[]][] = [
  ["add 0", 0, "add", ["INVALID_QUANTITY"]],
  ["add -1", -1, "add", ["INVALID_QUANTITY"]],
  ["add 21", 21, "add", ["INVALID_QUANTITY"]],
  ["add 2.5", 2.5, "add", ["INVALID_QUANTITY"]],
  ['add "2" (string)', "2", "add", ["OK", "INVALID_QUANTITY", "SDK_INPUT_VALIDATION", "VALIDATION_ERROR"]],
  ['add "lots"', "lots", "add", ["SDK_INPUT_VALIDATION", "INVALID_QUANTITY", "VALIDATION_ERROR"]],
  ["add null", null, "add", ["SDK_INPUT_VALIDATION", "VALIDATION_ERROR", "INVALID_QUANTITY", "OK"]],
  ["add true", true, "add", ["SDK_INPUT_VALIDATION", "VALIDATION_ERROR", "INVALID_QUANTITY"]],
  ["add 1e9", 1e9, "add", ["INVALID_QUANTITY"]],
  ["set -1", -1, "set", ["INVALID_QUANTITY"]],
  ["set 21", 21, "set", ["INVALID_QUANTITY"]],
  ["set 2.5", 2.5, "set", ["INVALID_QUANTITY"]],
  ['set "lots"', "lots", "set", ["SDK_INPUT_VALIDATION", "INVALID_QUANTITY", "VALIDATION_ERROR"]],
];
for (const [label, q, mode, allowed] of edges) {
  const r = await m.call("add_to_cart", { dish_id: "D0001", quantity: q, mode });
  const code = errCode(r);
  // M6b: a string "2" may be coerced, and null means "not set" (default quantity 1); both change the cart, reset below
  const accepted = code === "OK" && (label === 'add "2" (string)' || label === "add null");
  R.ok(`edge ${label}: code in ${allowed.join("|")}`, allowed.includes(code), { code, msg: !r.ok ? r.message.slice(0, 200) : "" });
  R.note(`${label} -> ${code}${!r.ok ? ": " + r.message.slice(0, 120).replace(/\n/g, " ") : ""}`);
  if (accepted) {
    await m.call("add_to_cart", { dish_id: "D0001", quantity: 2, mode: "set" });
  } else {
    R.ok(`edge ${label}: cart unchanged`, cartKey(await view()) === base, { label });
  }
}
// missing quantity -> 1
o = await m.call("add_to_cart", { dish_id: "D0001" });
check("missing quantity -> +1 (3)", o, { items: { D0001: 3 }, rest: "R001" });
await m.call("add_to_cart", { dish_id: "D0001", quantity: 2, mode: "set" });
// set 20 ok; set 1 ok
o = await m.call("add_to_cart", { dish_id: "D0001", quantity: 20, mode: "set" });
check("set 20 allowed", o, { items: { D0001: 20 }, rest: "R001" });
o = await m.call("add_to_cart", { dish_id: "D0001", quantity: 1 });
R.ok("cumulative add past 20 (20+1) -> INVALID_QUANTITY", !o.ok && o.code === "INVALID_QUANTITY", errCode(o));
check("qty stays 20 after rejected add", await view(), { items: { D0001: 20 }, rest: "R001" });
o = await m.call("add_to_cart", { dish_id: "D0001", quantity: 1, mode: "set" });
check("set 1 after 20", o, { items: { D0001: 1 }, rest: "R001" });
o = await m.call("add_to_cart", { dish_id: "D0001", quantity: 19 });
check("add 19 to reach exactly 20", o, { items: { D0001: 20 }, rest: "R001" });
await m.call("add_to_cart", { dish_id: "D0001", quantity: 3, mode: "set" });

// --- dish id leniency + unknown
o = await m.call("add_to_cart", { dish_id: "d0002", quantity: 1 });
check("lowercase d0002 accepted", o, { items: { D0001: 3, D0002: 1 }, rest: "R001" });
const idCases: [string, string, string[]][] = [
  ["D9999", "unknown dish", ["DISH_NOT_FOUND"]],
  ["D0000", "D0000", ["DISH_NOT_FOUND"]],
  ["xyz", "garbage", ["DISH_NOT_FOUND", "VALIDATION_ERROR", "SDK_INPUT_VALIDATION"]],
  ["", "empty", ["DISH_NOT_FOUND", "VALIDATION_ERROR", "SDK_INPUT_VALIDATION"]],
  ["R001", "restaurant id as dish", ["DISH_NOT_FOUND", "VALIDATION_ERROR"]], // M6b: VALIDATION_ERROR with a get_menu hint (L-C4)
  ["D0001' OR 1=1 --", "sql-ish", ["DISH_NOT_FOUND", "VALIDATION_ERROR", "SDK_INPUT_VALIDATION"]],
];
const before = cartKey(await view());
for (const [id, label, allowed] of idCases) {
  const r = await m.call("add_to_cart", { dish_id: id, quantity: 1 });
  R.ok(`dish_id ${label}`, !r.ok && allowed.includes(r.code), errCode(r));
}
R.ok("cart unchanged after bad dish ids", cartKey(await view()) === before);
const ws = await m.call("add_to_cart", { dish_id: " D0002 ", quantity: 1 });
R.note(`dish_id " D0002 " (padded) -> ${errCode(ws)}`);
await m.call("add_to_cart", { dish_id: "D0002", quantity: 1, mode: "set" });

// --- closed restaurant, other-city dish
const closed = "R013"; const closedDish = dishesByRestaurant.get(closed)![0]!.id;
o = await m.call("add_to_cart", { dish_id: closedDish });
R.ok("closed restaurant dish -> RESTAURANT_CLOSED", !o.ok && o.code === "RESTAURANT_CLOSED", errCode(o));
const closedBlr2 = restaurants.find((r) => r.city === "Bengaluru" && !r.is_open && r.id !== closed)!;
o = await m.call("add_to_cart", { dish_id: dishesByRestaurant.get(closedBlr2.id)![0]!.id });
R.ok(`2nd closed restaurant ${closedBlr2.id} -> RESTAURANT_CLOSED`, !o.ok && o.code === "RESTAURANT_CLOSED", errCode(o));
const otherCity = restaurants.find((r) => r.city === "Mumbai" && r.is_open)!;
const otherDish = dishesByRestaurant.get(otherCity.id)![0]!.id;
o = await m.call("add_to_cart", { dish_id: otherDish });
R.ok("other-city dish -> CITY_MISMATCH", !o.ok && o.code === "CITY_MISMATCH", errCode(o));
o = await m.call("add_to_cart", { dish_id: otherDish, replace_cart: true });
R.ok("other-city dish with replace_cart -> CITY_MISMATCH", !o.ok && o.code === "CITY_MISMATCH", errCode(o));
R.ok("cart untouched after closed/other-city (incl. replace_cart)", cartKey(await view()) === cartKey(await m2.call("view_cart")) && (await view()).ok && (await view() as any).out.items.length === 2);
const mumClosed = restaurants.find((r) => r.city === "Mumbai" && !r.is_open)!;
o = await m.call("add_to_cart", { dish_id: dishesByRestaurant.get(mumClosed.id)![0]!.id });
R.note(`closed + other-city dish -> ${errCode(o)} (priority CITY_MISMATCH > RESTAURANT_CLOSED per get_menu rule)`);
R.ok("closed+other-city -> CITY_MISMATCH", !o.ok && o.code === "CITY_MISMATCH", errCode(o));

// --- MULTI_RESTAURANT_CART + replace_cart
const rB = restaurants.find((r) => r.city === "Bengaluru" && r.is_open && r.id !== "R001")!;
const dB = dishesByRestaurant.get(rB.id)!;
const base2 = cartKey(await view());
o = await m.call("add_to_cart", { dish_id: dB[0]!.id });
R.ok("other restaurant -> MULTI_RESTAURANT_CART", !o.ok && o.code === "MULTI_RESTAURANT_CART", errCode(o));
if (!o.ok) R.note(`MULTI msg: ${o.message}`);
o = await m.call("add_to_cart", { dish_id: dB[0]!.id, replace_cart: false });
R.ok("replace_cart:false explicit -> MULTI_RESTAURANT_CART", !o.ok && o.code === "MULTI_RESTAURANT_CART", errCode(o));
R.ok("cart unchanged after MULTI", cartKey(await view()) === base2);
// failed replace attempts must not clear the cart
for (const [label, args, code] of [
  ["replace_cart + qty 21", { dish_id: dB[0]!.id, quantity: 21, replace_cart: true }, "INVALID_QUANTITY"],
  ["replace_cart + qty 0 add", { dish_id: dB[0]!.id, quantity: 0, replace_cart: true }, "INVALID_QUANTITY"],
  ["replace_cart + unknown dish", { dish_id: "D9999", replace_cart: true }, "DISH_NOT_FOUND"],
  ["replace_cart + closed dish", { dish_id: closedDish, replace_cart: true }, "RESTAURANT_CLOSED"],
] as [string, any, string][]) {
  const r = await m.call("add_to_cart", args);
  R.ok(`${label} -> ${code}`, !r.ok && r.code === code, errCode(r));
  R.ok(`${label}: cart NOT cleared`, cartKey(await view()) === base2, { now: cartKey(await view()) });
}
o = await m.call("add_to_cart", { dish_id: dB[0]!.id, quantity: 2, replace_cart: true });
check("replace_cart true replaces cart", o, { items: { [dB[0]!.id]: 2 }, rest: rB.id });
o = await m.call("add_to_cart", { dish_id: dB[1]!.id, quantity: 1, replace_cart: true });
check("replace_cart true, same restaurant: keeps existing lines (observed)", o, { items: { [dB[0]!.id]: 2, [dB[1]!.id]: 1 }, rest: rB.id });
R.note("replace_cart=true on the SAME restaurant does not clear the cart (adds); spec: replace_cart is for another restaurant");
// back to R001 via replace + preview works
o = await m.call("add_to_cart", { dish_id: "D0001", quantity: 1, replace_cart: true });
check("replace back to R001", o, { items: { D0001: 1 }, rest: "R001" });
// set 0 on dish from other restaurant while cart non-empty
o = await m.call("add_to_cart", { dish_id: dB[0]!.id, quantity: 0, mode: "set" });
R.note(`set 0 of dish from other restaurant, cart non-empty -> ${errCode(o)}`);
R.ok("set 0 other-restaurant dish leaves cart intact", cartKey(await view()) === cartKey(await m2.call("view_cart")) && (await view() as any).out.items.length === 1, errCode(o));
// mode invalid / extra key
o = await m.call("add_to_cart", { dish_id: "D0001", quantity: 1, mode: "foo" });
R.ok("mode 'foo' rejected", !o.ok, errCode(o));
R.note(`mode foo -> ${errCode(o)}`);
o = await m.call("add_to_cart", { dish_id: "D0001", quantity: 1, mode: "SET" });
R.note(`mode "SET" uppercase -> ${errCode(o)}`);
await m.call("add_to_cart", { dish_id: "D0001", quantity: 1, mode: "set" });
o = await m.call("add_to_cart", { dish_id: "D0001", quantity: 1, mode: "set", address: "123 Evil St", delivery_address: "x" });
R.ok("extra address keys ignored", o.ok, errCode(o));
// preview shows address from profile only
p = await m.call("preview_order");
R.ok("preview delivery_address from profile (city centre)", p.ok && p.out.delivery_address.city === "Bengaluru" && Math.abs(p.out.delivery_address.lat - cityCentre.get("Bengaluru")!.lat) < 1e-4 && !JSON.stringify(p.out).includes("Evil"), p.ok ? p.out.delivery_address : errCode(p));
R.ok("preview eta == key", p.ok && p.out.eta_minutes === expectedEta("R001", ["D0001"]) && p.out.total === price("D0001"), p.ok ? [p.out.eta_minutes, expectedEta("R001", ["D0001"])] : 0);
R.ok("preview shape: expires, flags, instruction", p.ok && p.out.over_budget === false && p.out.requires_reconfirmation === false && p.out.reconfirmation_reasons.length === 0 && /explicit yes/.test(p.out.instruction), p.ok ? p.out : 0);

// --- diet/allergen via add (extra)
const vegU = await Mcp.forProfile({ diet: "veg", allergens: [], city: "Bengaluru", budget: 500 });
const nonvegDish = dishesByRestaurant.get("R001")!.find((d) => d.veg_type === "nonveg");
if (nonvegDish) { const r = await vegU.call("add_to_cart", { dish_id: nonvegDish.id }); R.ok("veg user + nonveg dish -> DIET_CONFLICT", !r.ok && r.code === "DIET_CONFLICT", errCode(r)); }
const peaDish = dishesByRestaurant.get("R001")!.find((d) => d.allergens.includes("peanut"));
const alU = await Mcp.forProfile({ diet: "nonveg", allergens: ["peanut"], city: "Bengaluru", budget: 500 });
if (peaDish) {
  const r = await alU.call("add_to_cart", { dish_id: peaDish.id });
  R.ok("peanut user + peanut dish -> ALLERGEN_CONFLICT", !r.ok && r.code === "ALLERGEN_CONFLICT", errCode(r));
  await alU.call("add_to_cart", { dish_id: dishesByRestaurant.get("R001")!.find((d) => !d.allergens.includes("peanut") && d.id !== peaDish.id)!.id });
  const k = cartKey(await alU.call("view_cart"));
  const r2 = await alU.call("add_to_cart", { dish_id: peaDish.id, replace_cart: true });
  R.ok("replace_cart + allergen dish -> ALLERGEN_CONFLICT, cart kept", !r2.ok && r2.code === "ALLERGEN_CONFLICT" && cartKey(await alU.call("view_cart")) === k, errCode(r2));
  void restaurantById;
}
// user isolation
const other = await user(500);
R.ok("another user's cart is empty", (await other.call("view_cart") as any).out?.items.length === 0);
R.save();
