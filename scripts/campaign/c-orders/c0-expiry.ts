// Checks confirmation expiry (real 5 minutes: not scaled by SIM_SPEED) and the boundary just before it.
// Takes ~5.5 min of wall time but only ~12 calls. Run in the background:
//   pnpm exec tsx scripts/campaign/c-orders/c0-expiry.ts
import { Recorder, user, sleep, errCode, cartKey } from "./common.ts";
import { estimate } from "../lib/client.ts";

const R = new Recorder("c0-expiry");
estimate("expiry test", 14, 1500, 1);
console.log("[estimate] wall time ~5.5 min mostly waiting (expiry is real-time)");
const m = await user(500);
const add = await m.call("add_to_cart", { dish_id: "D0001", quantity: 1 }); // R001 Bengaluru, 343
R.ok("setup add", add.ok, add);
const t0 = Date.now();
const p1 = await m.call("preview_order");
const p2 = await m.call("preview_order");
R.ok("two previews succeed", p1.ok && p2.ok, [p1, p2].map(errCode));
if (!p1.ok || !p2.ok) { R.save(); process.exit(1); }
const exp = Date.parse(p1.out.expires_at);
const delta = (exp - t0) / 1000;
R.ok("expires_at ~ now+300s (unscaled)", Math.abs(delta - 300) < 5, { delta });
R.note(`expires_at - client now = ${delta.toFixed(1)}s`);
// Second preview must not invalidate the first (spec silent; observing)
await sleep(240_000 - (Date.now() - t0));
// at ~240s: still valid. Use p2 now.
const ok2 = await m.call("place_order", { confirmation_id: p2.out.confirmation_id });
R.ok("place with 2nd preview at ~240s succeeds (not expired)", ok2.ok, errCode(ok2));
const tOrder = Date.now();
// re-add a cart so the expired p1 is judged on its own, cart non-empty and equal to the previewed cart
const re = await m.call("add_to_cart", { dish_id: "D0001", quantity: 1 });
R.ok("re-add after order", re.ok, errCode(re));
const before = cartKey(await m.call("view_cart"));
const wait = exp + 3000 - Date.now();
console.log(`waiting ${(wait / 1000).toFixed(0)}s for expiry`);
await sleep(Math.max(0, wait));
const exp1 = await m.call("place_order", { confirmation_id: p1.out.confirmation_id });
// M6a/M6b (PLAN §9): placing p2 retired every open confirmation, p1 included, so USED is the specified answer here
R.ok("expired id (retired by the p2 order) -> CONFIRMATION_USED|EXPIRED", !exp1.ok && ["CONFIRMATION_USED", "CONFIRMATION_EXPIRED"].includes(exp1.code), errCode(exp1));
if (!exp1.ok) R.note(`expired message: ${exp1.message}`);
const after = cartKey(await m.call("view_cart"));
R.ok("cart untouched after expired attempt", before === after, { before, after });
const tr = await m.call("track_order");
R.ok("no new order after expired attempt (latest is the 240s order)", tr.ok && tr.out.order_id === (ok2.ok ? ok2.out.order_id : "?"), tr.ok ? tr.out.order_id : errCode(tr));
// a fresh preview works again and (not-expired) used afterwards
const p3 = await m.call("preview_order");
R.ok("new preview after expiry works", p3.ok, errCode(p3));
if (p3.ok) {
  const pl = await m.call("place_order", { confirmation_id: p3.out.confirmation_id });
  R.ok("place with fresh id after expiry succeeds", pl.ok, errCode(pl));
}
void tOrder;
R.save();
