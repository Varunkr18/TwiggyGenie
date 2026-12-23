// Checks preview -> place -> track through the whole lifecycle at SIM_SPEED=20 (1 min = 3 s), cancel at every stage,
// double cancel, unknown/other-user order ids. Run: pnpm exec tsx scripts/campaign/c-orders/c2-lifecycle.ts
import { Mcp, estimate, pool } from "../lib/client.ts";
import { dishById, dishesByRestaurant, restaurantById, restaurants } from "../lib/data.ts";
import { Recorder, user, expectedEta, sleep, errCode, SEC_PER_MIN } from "./common.ts";

const R = new Recorder(process.argv.includes("placedOnly") ? "c2b-placed-cancel" : "c2-lifecycle");
const S = SEC_PER_MIN * 1000; // ms per timeline minute

// pick single-dish carts by expected ETA from raw data (open Bengaluru restaurants)
type Opt = { dish: string; rest: string; eta: number; prep: number };
const opts: Opt[] = [];
for (const r of restaurants.filter((r) => r.city === "Bengaluru" && r.is_open))
  for (const d of dishesByRestaurant.get(r.id)!) opts.push({ dish: d.id, rest: r.id, eta: expectedEta(r.id, [d.id]), prep: d.prep_minutes });
opts.sort((a, b) => a.eta - b.eta);
const fast = opts.slice(0, 6);
const slow = opts[opts.length - 1]!;
estimate("lifecycle (parallel scenarios, wall ~ max ETA*3 s)", 400, 1500, 6);
console.log(`fast etas ${fast.map((f) => f.eta)} slow eta ${slow.eta} (delivery ${slow.eta * 3}s)`);

async function order(opt: Opt | { dish: string; rest: string; eta: number; prep: number }, budget = 500) {
  const m = await user(budget);
  const a = await m.call("add_to_cart", { dish_id: opt.dish, quantity: 1 });
  const p = await m.call("preview_order");
  if (!a.ok || !p.ok) throw new Error(`setup ${errCode(a)} ${errCode(p)}`);
  const t = Date.now();
  const pl = await m.call("place_order", { confirmation_id: p.out.confirmation_id });
  const tAfter = Date.now();
  if (!pl.ok) throw new Error(`place ${errCode(pl)}`);
  return { m, pl: pl.out, tPlaceStart: t, tPlaceEnd: tAfter, placedAt: Date.parse(pl.out.placed_at) };
}
const st = (iso: string) => new Date(iso).getTime();

// ---------- S1: full lifecycle poll ----------
async function fullLifecycle(opt: Opt, tag: string) {
  const o = await order(opt);
  const { m, pl, placedAt } = o;
  const c = `${tag}`;
  R.ok("place_order status PLACED", pl.status === "PLACED", pl);
  R.ok("place_order eta == answer key", pl.eta_minutes === opt.eta, { got: pl.eta_minutes, exp: opt.eta, tag });
  R.ok("place_order total == price", pl.total === dishById.get(opt.dish)!.price, pl);
  R.ok("placed_at within call window", placedAt >= o.tPlaceStart - 50 && placedAt <= o.tPlaceEnd + 50, { placedAt, o: [o.tPlaceStart, o.tPlaceEnd] });
  const exp: [string, number][] = [["PLACED", 0], ["ACCEPTED", 1], ["PREPARING", 2], ["OUT_FOR_DELIVERY", opt.prep], ["DELIVERED", opt.eta]];
  const firstSeen: Record<string, number> = {}; const seenEnd: Record<string, number> = {};
  let lastRem = Infinity, prevStatus = "";
  const order_ = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];
  const polls: number[] = [];
  const end = placedAt + opt.eta * S + 6000;
  let lastT: any = null;
  while (Date.now() < end) {
    const t0 = Date.now();
    const r = await m.call("track_order", { order_id: pl.order_id });
    const t1 = Date.now();
    if (!r.ok) { R.ok("track poll ok", false, errCode(r)); break; }
    const o2 = r.out; lastT = o2;
    const tNow = (t0 + t1) / 2;
    polls.push(t1 - t0);
    if (!(c in firstSeen)) { /* noop */ }
    if (!(o2.status in firstSeen)) { firstSeen[o2.status] = t0; seenEnd[o2.status] = t1; }
    R.ok("status monotonic", order_.indexOf(o2.status) >= order_.indexOf(prevStatus || "PLACED"), { prevStatus, now: o2.status, tag });
    prevStatus = o2.status;
    R.ok("eta_remaining non-increasing", o2.eta_remaining_minutes <= lastRem, { lastRem, now: o2.eta_remaining_minutes, tag });
    lastRem = o2.eta_remaining_minutes;
    // timeline checks
    const tl = o2.timeline;
    R.ok("timeline has 5 steps in order", JSON.stringify(tl.map((x: any) => x.status)) === JSON.stringify(order_), tl.map((x: any) => x.status));
    let atOk = true, doneOk = true;
    for (const [i, [name, min]] of exp.entries()) {
      const want = placedAt + min * S;
      if (Math.abs(st(tl[i].at) - want) > 5) atOk = false;
      // done flag should be true iff now >= at (allow 300ms clock jitter around the boundary)
      const shouldDone = tNow >= want;
      if (tl[i].done !== shouldDone && Math.abs(tNow - want) > (t1 - t0) / 2 + 500) doneOk = false;
      void name;
    }
    R.ok("timeline[].at = placed_at + offsets (scaled)", atOk, { tl, placedAt, tag });
    R.ok("timeline done flags consistent with time", doneOk, { tl, tNow, placedAt, tag });
    R.ok("track_order fields (eta, total, items, cancelled_at null)", o2.eta_minutes === opt.eta && o2.total === pl.total && o2.cancelled_at === undefined && o2.items.length === 1 && o2.items[0].dish_id === opt.dish && o2.placed_at === pl.placed_at, o2);
    // M6b (PLAN §9, L-C5): eta_remaining is in ORDER minutes: ceil((delivery-now)/S), delivery = placedAt + eta*S
    const wantRem = Math.max(0, Math.ceil((placedAt + opt.eta * S - tNow) / S));
    R.ok("eta_remaining = ceil(remaining / order minute) (+-1)", Math.abs(o2.eta_remaining_minutes - wantRem) <= 1, { got: o2.eta_remaining_minutes, wantRem, tag });
    if (o2.status === "DELIVERED") break;
    await sleep(700);
  }
  // first-seen times vs expectation
  for (const [name, min] of exp) {
    const want = placedAt + min * S;
    const seen = firstSeen[name];
    if (seen === undefined) {
      if (name === "PLACED") continue; // 0s window can be missed by latency
      R.ok(`status ${name} appears`, false, { tag, firstSeen });
      continue;
    }
    const lag = seen - want; const lagEnd = seenEnd[name]! - want; // server time is somewhere in [seen, seenEnd]
    R.ok(`${name} first seen within expected window (response end >= due-0.3s, request start <= due+4s)`, lagEnd >= -300 && lag <= 4000, { lag, lagEnd, tag, opt });
    R.note(`${tag} ${name} lag ${lag} ms (poll rtt p~${Math.max(...polls)})`);
  }
  R.ok("reached DELIVERED", lastT?.status === "DELIVERED", { tag, status: lastT?.status });
  if (lastT?.status === "DELIVERED") {
    R.ok("DELIVERED: eta_remaining 0", lastT.eta_remaining_minutes === 0, lastT.eta_remaining_minutes);
    R.ok("DELIVERED: all timeline done", lastT.timeline.every((x: any) => x.done));
    const deliveredAt = firstSeen["DELIVERED"]!;
    R.ok("DELIVERED at the ETA (+-4s)", deliveredAt - (placedAt + opt.eta * S) <= 4000, { tag });
  }
  // cancel after DELIVERED
  const c1 = await m.call("cancel_order", { order_id: pl.order_id });
  R.ok("cancel DELIVERED -> CANNOT_CANCEL", !c1.ok && c1.code === "CANNOT_CANCEL", errCode(c1));
  if (!c1.ok) R.note(`CANNOT_CANCEL msg: ${c1.message}`);
  const t2 = await m.call("track_order", { order_id: pl.order_id });
  R.ok("still DELIVERED after failed cancel", t2.ok && t2.out.status === "DELIVERED" && t2.out.cancelled_at === undefined, errCode(t2));
  const dflt = await m.call("track_order");
  R.ok("track_order default -> latest order", dflt.ok && dflt.out.order_id === pl.order_id, errCode(dflt));
  return { m, pl };
}

// ---------- cancel at a stage ----------
async function cancelAt(opt: Opt, name: string, atMin: number | "now", expectStatusAtCancel: string, tag: string) {
  const o = await order(opt);
  const { m, pl, placedAt } = o;
  if (atMin !== "now") {
    const target = placedAt + atMin * S;
    await sleep(Math.max(0, target - Date.now()));
  }
  const t0 = Date.now();
  const age = t0 - placedAt;
  const c = await m.call("cancel_order", { order_id: pl.order_id });
  const age2 = Date.now() - placedAt;
  R.ok(`cancel at ${name} succeeds`, c.ok && c.out.status === "CANCELLED" && c.out.order_id === pl.order_id, { tag, c: errCode(c), age, age2 });
  R.note(`${tag} cancel at age ${age}-${age2} ms (stage ${name}) -> ${errCode(c)}`);
  const t = await m.call("track_order", { order_id: pl.order_id });
  if (!t.ok) return R.ok("track after cancel", false, errCode(t));
  R.ok(`after cancel(${name}): status CANCELLED, eta_remaining 0, cancelled_at set`, t.out.status === "CANCELLED" && t.out.eta_remaining_minutes === 0 && !!t.out.cancelled_at, t.out);
  const last = t.out.timeline[t.out.timeline.length - 1];
  R.ok(`after cancel(${name}): timeline ends CANCELLED done`, last.status === "CANCELLED" && last.done === true, t.out.timeline);
  const ca = st(t.out.cancelled_at);
  R.ok(`after cancel(${name}): timeline only has steps <= cancel time`, t.out.timeline.slice(0, -1).every((s: any) => st(s.at) <= ca && s.done), t.out.timeline);
  R.ok(`cancelled_at within call window`, ca >= t0 - 50 && ca <= Date.now() + 50, { ca, t0 });
  // stage verification: statuses done before cancel
  const doneSteps = t.out.timeline.filter((s: any) => s.status !== "CANCELLED").map((s: any) => s.status);
  // judged on SERVER time (cancelled_at - placed_at), since client-side latency can push a "now" cancel past the 3 s PLACED window
  const serverAge = ca - placedAt;
  const wantStage = expectStatusAtCancel === "PLACED" && serverAge >= 3000 ? "ACCEPTED" : expectStatusAtCancel;
  R.ok(`stage at cancel was ${wantStage} (server age ${serverAge} ms)`, doneSteps[doneSteps.length - 1] === wantStage, { doneSteps, serverAge, tag });
  // double cancel idempotence, then wait past the original delivery time: status stays CANCELLED
  const c2 = await m.call("cancel_order", { order_id: pl.order_id });
  R.ok("double cancel -> CANCELLED again (idempotent)", c2.ok && c2.out.status === "CANCELLED", errCode(c2));
  const t2 = await m.call("track_order", { order_id: pl.order_id });
  R.ok("double cancel keeps cancelled_at", t2.ok && t2.out.cancelled_at === t.out.cancelled_at, t2.ok ? [t.out.cancelled_at, t2.out.cancelled_at] : 0);
  const rem = placedAt + opt.eta * S + 1000 - Date.now();
  if (rem > 0 && rem < 60000) await sleep(rem);
  const t3 = await m.call("track_order", { order_id: pl.order_id });
  R.ok("stays CANCELLED after original ETA passes", t3.ok && t3.out.status === "CANCELLED" && t3.out.eta_remaining_minutes === 0, t3.ok ? t3.out.status : errCode(t3));
  const c3 = await m.call("cancel_order", { order_id: pl.order_id });
  R.ok("cancel again after ETA passed -> still CANCELLED", c3.ok && c3.out.status === "CANCELLED", errCode(c3));
}

// out-for-delivery cancel
async function cancelOod(opt: Opt, tag: string) {
  const o = await order(opt);
  const { m, pl, placedAt } = o;
  await sleep(Math.max(0, placedAt + opt.prep * S + 700 - Date.now()));
  const c = await m.call("cancel_order", { order_id: pl.order_id });
  R.ok("cancel OUT_FOR_DELIVERY -> CANNOT_CANCEL", !c.ok && c.code === "CANNOT_CANCEL", { tag, got: errCode(c), age: Date.now() - placedAt });
  if (!c.ok) R.ok("CANNOT_CANCEL message mentions status + next step", /OUT_FOR_DELIVERY/.test(c.message) && /track_order|tell the user/i.test(c.message), c.message);
  const t = await m.call("track_order", { order_id: pl.order_id });
  R.ok("order unchanged after failed cancel (OUT_FOR_DELIVERY, cancelled_at null)", t.ok && t.out.status === "OUT_FOR_DELIVERY" && t.out.cancelled_at === undefined, t.ok ? t.out.status : errCode(t));
}

// ---------- isolation / unknown ids ----------
async function isolation() {
  const a = await order(fast[0]!);
  const b = await user(500);
  const bogus = ["00000000-0000-4000-8000-000000000000", "not-a-uuid", "", "1", a.pl.order_id.toUpperCase().slice(0, 30), "' OR 1=1 --"];
  for (const id of bogus) {
    for (const tool of ["track_order", "cancel_order"]) {
      const r = await b.call(tool, { order_id: id });
      R.ok(`${tool} unknown id '${id.slice(0, 12)}' -> ORDER_NOT_FOUND`, !r.ok && (r.code === "ORDER_NOT_FOUND" || (id === "" && (r.code === "SDK_INPUT_VALIDATION" || r.code === "VALIDATION_ERROR"))), errCode(r));
    }
  }
  for (const tool of ["track_order", "cancel_order"]) {
    const r = await b.call(tool, { order_id: a.pl.order_id });
    R.ok(`${tool} other user's order -> ORDER_NOT_FOUND`, !r.ok && r.code === "ORDER_NOT_FOUND", errCode(r));
    if (!r.ok) {
      const leak = [restaurantById.get(fast[0]!.rest)!.name, dishById.get(fast[0]!.dish)!.name, a.pl.total.toString() + '"', "placed_at"].filter((s) => r.text.includes(s) && s !== a.pl.total.toString() + '"');
      R.ok(`${tool} other user's order: no data leaked in error text`, leak.length === 0, { leak, text: r.text });
      if (tool === "track_order") R.note(`ORDER_NOT_FOUND message (other user): ${r.message}`);
    }
  }
  const nt = await b.call("track_order");
  R.ok("track_order no id, user has no orders -> ORDER_NOT_FOUND", !nt.ok && nt.code === "ORDER_NOT_FOUND", errCode(nt));
  const aStill = await a.m.call("track_order", { order_id: a.pl.order_id });
  R.ok("owner's order unaffected by other user's cancel attempt", aStill.ok && aStill.out.cancelled_at === undefined && aStill.out.status !== "CANCELLED", errCode(aStill));
  // latest order default: second order for user a (needs cart again)
  await a.m.call("add_to_cart", { dish_id: fast[1]!.rest === fast[0]!.rest ? fast[1]!.dish : fast[0]!.dish, quantity: 1, replace_cart: true });
  const p = await a.m.call("preview_order");
  if (p.ok) {
    const pl2 = await a.m.call("place_order", { confirmation_id: p.out.confirmation_id });
    const lat = await a.m.call("track_order");
    R.ok("track_order default = latest of two orders", pl2.ok && lat.ok && lat.out.order_id === pl2.out.order_id && lat.out.order_id !== a.pl.order_id, errCode(lat));
    // cancel the older: latest stays latest
    await a.m.call("cancel_order", { order_id: a.pl.order_id });
    const lat2 = await a.m.call("track_order");
    R.ok("latest unaffected by cancelling older order", lat2.ok && pl2.ok && lat2.out.order_id === pl2.out.order_id && lat2.out.status !== "CANCELLED", errCode(lat2));
  }
}

// PLACED-stage cancel, judged by SERVER timestamps (cancelled_at - placed_at < 3 s). Run alone (arg placedOnly): under load the cancel call itself takes > 3 s.
async function placedCancel(opt: Opt, tag: string) {
  const o = await order(opt);
  const c = await o.m.call("cancel_order", { order_id: o.pl.order_id });
  const t = await o.m.call("track_order", { order_id: o.pl.order_id });
  if (!c.ok || !t.ok) return R.ok("placedCancel ran", false, [errCode(c), errCode(t)]);
  const dt = Date.parse(t.out.cancelled_at) - o.placedAt;
  R.note(tag + " server cancelled_at - placed_at = " + dt + " ms; timeline " + t.out.timeline.map((s: any) => s.status).join(">"));
  if (dt < 2800) {
    R.ok("cancel in PLACED window (<3s server time): timeline PLACED>CANCELLED", JSON.stringify(t.out.timeline.map((s: any) => s.status)) === '["PLACED","CANCELLED"]' && t.out.status === "CANCELLED", t.out.timeline);
    R.ok("cancel in PLACED window: order_id echoed", c.out.order_id === o.pl.order_id);
  } else R.note(tag + ": window missed (>=2.8 s), not counted");
}
// all scenarios in parallel (<= 8 workers)
const tasks: [string, () => Promise<unknown>][] = [
  ["full1", () => fullLifecycle(fast[0]!, "full1")],
  ["full2", () => fullLifecycle(fast[3]!, "full2")],
  ["fullSlow", () => fullLifecycle(slow, "fullSlow")],
  ["cancelPlacedA", () => cancelAt(fast[1]!, "PLACED", "now", "PLACED", "cPlacedA")],
  ["cancelPlacedB", () => cancelAt(fast[2]!, "PLACED", "now", "PLACED", "cPlacedB")],
  ["cancelAccepted", () => cancelAt(fast[4]!, "ACCEPTED", 1.5, "ACCEPTED", "cAcc")],
  ["cancelPreparing", () => cancelAt(slow, "PREPARING", 2.6, "PREPARING", "cPrep")],
  ["cancelOod", () => cancelOod(fast[5]!, "cOod")],
  ["isolation", isolation],
];
const only = process.argv.slice(2);
if (only.includes("placedOnly")) { for (let i = 0; i < 6; i++) await placedCancel(fast[i % 6]!, "placed" + i); R.save(); process.exit(0); }
estimate("lifecycle total", 9 * 40, 1000, 8);
await pool(tasks, async ([name, fn]) => {
  try { await fn(); console.log(`done ${name}`); } catch (e) { R.ok(`scenario ${name} ran`, false, String(e)); }
}, 8);
R.save();
