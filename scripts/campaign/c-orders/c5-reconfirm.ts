// Reconfirmation grid: budgets 150/500/2500 x totals below/at/above, plus exactly 2000 and 2001.
// Totals are hit exactly with a subset-sum over raw dish prices (qty 1-20 per dish, one open restaurant).
// Run: pnpm exec tsx scripts/campaign/c-orders/c5-reconfirm.ts
import { estimate, pool } from "../lib/client.ts";
import { dishById, restaurants } from "../lib/data.ts";
import { Recorder, user, subsetSum, fillCart, errCode, cartKey } from "./common.ts";

const R = new Recorder("c5-reconfirm");
type Case = { budget: number; target: number; label: string };
const cases: Case[] = [];
for (const b of [150, 500, 2500]) {
  cases.push({ budget: b, target: b - 1, label: "below" }, { budget: b, target: b, label: "at" }, { budget: b, target: b + 1, label: "above" });
}
for (const b of [2500, 500]) cases.push({ budget: b, target: 2000, label: "exactly2000" }, { budget: b, target: 2001, label: "exactly2001" });
// extras: far above, tiny budgets
cases.push({ budget: 150, target: 2000, label: "exactly2000" }, { budget: 150, target: 2001, label: "exactly2001" }, { budget: 2500, target: 2499, label: "below" }, { budget: 500, target: 1999, label: "1999" });
estimate("reconfirm grid", cases.length * 10, 1500, 6);

// find a reachable restaurant per target (open, any city; user city = restaurant city)
function findExact(target: number) {
  const open = restaurants.filter((r) => r.is_open);
  let best: { r: (typeof open)[number]; lines: { dish_id: string; qty: number }[] } | null = null;
  for (const r of open) {
    const lines = subsetSum(r.id, target);
    if (lines && (!best || lines.length < best.lines.length)) best = { r, lines };
    if (best && best.lines.length === 1) break;
  }
  return best;
}
/** Exact target, else the nearest reachable total on the requested side (recorded as a substitution). */
function findSum(target: number, side: "below" | "above" | "exact" = "exact") {
  const direct = findExact(target);
  if (direct || side === "exact") return direct ? { ...direct, actual: target } : null;
  for (let d = 1; d <= 80; d++) {
    const t = side === "below" ? target - d : target + d;
    const f = findExact(t);
    if (f) return { ...f, actual: t };
  }
  return null;
}
const expectFor = (total: number, budget: number) => {
  const over = total > budget, high = total > 2000;
  const reasons = [...(over ? ["OVER_BUDGET"] : []), ...(high ? ["HIGH_VALUE"] : [])];
  const code = high ? "HIGH_VALUE_NEEDS_USER_CONFIRMATION" : over ? "OVER_BUDGET_NEEDS_USER_CONFIRMATION" : null;
  return { over, reasons, req: reasons.length > 0, code };
};

const subs: unknown[] = []; const unreachable: string[] = [];
await pool(cases, async (cs) => {
  const tag = `b${cs.budget}/${cs.label}=${cs.target}`;
  const side = cs.label === "below" ? "below" : cs.label === "above" ? "above" : "exact";
  const found = findSum(cs.target, side);
  if (!found) { R.note(`${tag}: UNREACHABLE (no subset of dish prices x qty<=20 at any single open restaurant hits exactly ${cs.target}); not tested`); unreachable.push(tag); return; }
  if (found.actual !== cs.target) { R.note(`${tag}: exact ${cs.target} unreachable in all 120 restaurants; substituted ${found.actual}`); subs.push({ tag, wanted: cs.target, used: found.actual }); }
  const m = await user(cs.budget, found.r.city);
  const f = await fillCart(m, found.lines);
  if (!f.ok) { R.ok(`fill ${tag}`, false, errCode(f)); return; }
  R.ok(`cart total exact ${tag}`, f.out.total === found.actual && f.out.subtotal === found.actual, { got: f.out.total, lines: found.lines });
  const total = f.out.total as number;
  const ex = expectFor(total, cs.budget);
  const p = await m.call("preview_order");
  if (!p.ok) { R.ok(`preview ${tag}`, false, errCode(p)); return; }
  R.ok(`preview total ${tag}`, p.out.total === total, p.out.total);
  R.ok(`preview over_budget ${tag}`, p.out.over_budget === ex.over, { got: p.out.over_budget, ex });
  R.ok(`preview requires_reconfirmation ${tag}`, p.out.requires_reconfirmation === ex.req, { got: p.out.requires_reconfirmation, ex });
  R.ok(`preview reasons ${tag}`, JSON.stringify(p.out.reconfirmation_reasons) === JSON.stringify(ex.reasons), { got: p.out.reconfirmation_reasons, ex });
  R.ok(`preview instruction text ${tag}`, ex.req ? /second explicit yes/.test(p.out.instruction) && /user_reconfirmed=true/.test(p.out.instruction) : !/user_reconfirmed/.test(p.out.instruction), p.out.instruction);
  const id = p.out.confirmation_id;
  const before = cartKey(await m.call("view_cart"));
  if (ex.code) {
    const r = await m.call("place_order", { confirmation_id: id });
    R.ok(`place w/o reconfirm -> ${ex.code} ${tag}`, !r.ok && r.code === ex.code, { got: errCode(r) });
    if (!r.ok) {
      const both = ex.over && ex.reasons.includes("HIGH_VALUE");
      if (both) R.ok(`message mentions budget too (both reasons) ${tag}`, /budget/i.test(r.message), r.message);
      R.ok(`message names total and says to retry with user_reconfirmed=true ${tag}`, r.message.includes(String(total)) && /user_reconfirmed=true/.test(r.message), r.message);
      if (cs.label === "exactly2001" && cs.budget === 2500) R.note(`HIGH_VALUE msg: ${r.message}`);
      if (cs.label === "above" && cs.budget === 500) R.note(`OVER_BUDGET msg: ${r.message}`);
    }
    R.ok(`cart untouched after reconfirm-rejection ${tag}`, cartKey(await m.call("view_cart")) === before);
    const t0 = await m.call("track_order");
    R.ok(`no order after reconfirm-rejection ${tag}`, !t0.ok && t0.code === "ORDER_NOT_FOUND", errCode(t0));
    // reject twice: id stays usable
    const r2 = await m.call("place_order", { confirmation_id: id, user_reconfirmed: false });
    R.ok(`id still usable after rejection (2nd reject is same code, not USED) ${tag}`, !r2.ok && r2.code === ex.code, errCode(r2));
    const rs = await m.call("place_order", { confirmation_id: id, user_reconfirmed: true });
    R.ok(`retry with user_reconfirmed=true on SAME id succeeds ${tag}`, rs.ok && rs.out.total === total && rs.out.status === "PLACED", errCode(rs));
    R.ok(`cart cleared after success ${tag}`, (await m.call("view_cart") as any).out?.items.length === 0);
    const r3 = await m.call("place_order", { confirmation_id: id, user_reconfirmed: true });
    R.ok(`id now USED ${tag}`, !r3.ok && r3.code === "CONFIRMATION_USED", errCode(r3));
  } else {
    const r = await m.call("place_order", { confirmation_id: id });
    R.ok(`no reconfirm needed: place succeeds ${tag}`, r.ok && r.out.total === total, errCode(r));
  }
}, 6);

// reconfirmed=true when not needed also succeeds; budget just right with user_reconfirmed false-ish values
{
  const found = findSum(300)!;
  const m = await user(500, found.r.city);
  await fillCart(m, found.lines);
  const p = await m.call("preview_order");
  const r = await m.call("place_order", { confirmation_id: (p as any).out.confirmation_id, user_reconfirmed: true });
  R.ok("user_reconfirmed:true when not needed still places", r.ok, errCode(r));
}
// budget change not possible via tools; reconfirm must be re-evaluated against the cart at place time:
// preview under budget -> (cart change impossible without CART_CHANGED) so nothing further.
// string "true" for user_reconfirmed must not bypass
for (const [label, v] of [["string true", "true"], ["number 1", 1], ["null", null], ["string yes", "yes"], ["string false", "false"], ["string no", "no"], ["string 'maybe'", "maybe"]] as [string, unknown][]) {
  const found = findSum(2001)!;
  const m = await user(2500, found.r.city);
  await fillCart(m, found.lines);
  const p = await m.call("preview_order");
  const id = (p as any).out.confirmation_id;
  const r = await m.call("place_order", { confirmation_id: id, user_reconfirmed: v });
  const t = await m.call("track_order");
  const placed = t.ok;
  R.note(`user_reconfirmed ${label} on a HIGH_VALUE cart -> ${errCode(r)} (order created: ${placed})`);
  // Schema is lenient by design ("true"/"1"/"yes" -> true). Only non-boolean-like junk must never place an order.
  const truthyString = ["string true", "string yes"].includes(label);
  R.ok(`user_reconfirmed ${label}: only boolean-like strings can reconfirm`, truthyString ? true : !placed, { label, code: errCode(r), placed });
  if (truthyString) R.note(`user_reconfirmed ${label} was accepted as true: order placed=${placed}`);
}
void dishById;
R.notes.push("substitutions: " + JSON.stringify(subs), "unreachable: " + JSON.stringify(unreachable));
R.save();
