# Area C: order flow and confirmation

Server: http://localhost:4100, SIM_SPEED=20, shared with 4 other agents (RTT 0.8 to 4.7 s under load).
Answer key: raw `data/*.json` via `scripts/campaign/lib/data.ts` and PLAN §7-§10 only. No app imports.
Time spent: about 30 min wall, 5 of them the real-time expiry wait.

## Result in one paragraph

No critical or high finding. All safety paths held: all forged, garbage, other-user, used, expired and changed-cart confirmation
cases never created an order and never touched the cart; 10-way place_order races gave exactly 1 order; the
20-per-dish cap held under 10 parallel adds; the order lifecycle matches the timeline within noise; the
reconfirmation rule is correct at the exact edges (₹2000/₹2001, budget at/above). Findings are medium/low only.

## Coverage

| check | combinations | passed | failed | script |
|---|---|---|---|---|
| Cart paths (add/accumulate/set/remove, quantity edges, closed/other-city/unknown dish, replace_cart, view_cart, CART_EMPTY, preview shape, isolation) | 83 | 82 | 1 | c1-cart |
| Lifecycle poll (3 full orders, every status vs placed_at + offsets, timeline at/done, eta_remaining monotonic, DELIVERED at ETA) | 66 distinct checks, 2071 assertions | 2071 | 0 | c2-lifecycle |
| Cancel at PLACED / ACCEPTED / PREPARING / OUT_FOR_DELIVERY / DELIVERED, double cancel, after-ETA, unknown + other-user order ids | included above + 6 isolated PLACED runs | 12 (placed-only) | 0 | c2-lifecycle, c2b |
| Confirmation forgery (13 garbage ids x place with/without user_reconfirmed, other user, used, 6 cart-change kinds, changed-and-back, 2 previews, padded/upper id) | 123 | 118 | 5 | c3-forgery |
| Expiry (preview P1+P2; place P2 at ~240 s OK; P1 after 300 s) | 10 | 10 | 0 | c0-expiry |
| Concurrency (3x place x10, 6 previews x6 places, 5 add bursts x10, 2 restaurant races x10, cancel x10, place-vs-add) | 33 | 47 assertions | 0 | c4-concurrency |
| Reconfirm grid (budgets 150/500/2500 x below/at/above, ₹2000, ₹2001 with budgets 150/500/2500, 1999, 2499, flag-value types) | 17 cases, 193 checks | 207 | 0 | c5-reconfirm |

Sampling: nothing sampled down. Gaps in the grid, because no subset of dish prices (qty 1-20, one open
restaurant, all 120 tried) hits the number: budget 150 "exactly at" (₹150) was NOT tested; 149 -> 148 used,
501 -> 502 used, 2501 -> 2502 used. Exact ₹500, ₹2000, ₹2001, ₹2500, ₹499, ₹2499, ₹1999 were all hit exactly.
Failed counts above are all the findings below (c1: 1 = F4; c3: 5 = F3).

## Findings (all new unless marked known)

### F1 medium, NEW: `user_reconfirmed` accepts the strings "true" and "yes" (also "1")
- Tool place_order, user nonveg budget 2500, cart total ₹2001 (HIGH_VALUE), `{confirmation_id, user_reconfirmed:"true"}` or `"yes"`.
- Expected: second-yes flag must be a real boolean `true` (PLAN §7: "boolean, default false"; hard safety rule).
- Actual: order placed (2 of 2 tried). `"false"`/`"no"` are read as false; number 1, null, "maybe" -> SDK_INPUT_VALIDATION.
- Cause: `looseBoolean` in `packages/shared/src/commerce.ts:55` coerces "true"/"1"/"yes". Spec says be lenient with format, so this may be intended, but it is the one flag that proves a second user yes.
- Fix: do not coerce user_reconfirmed (accept only JSON boolean true); keep leniency for replace_cart.

### F2 low, NEW: a stale unused preview can be redeemed for a rebuilt identical cart
- User A (nonveg, budget 500): add D0001, preview twice (ids P1, P2), place P1, add D0001 again (same cart), place P2 -> second order placed (observed).
- Expected by spec: hash match is allowed, so this follows PLAN §9. But the user never said yes to the second order.
- Count: 1 of 1. Fix: when an order is placed, mark the user's other open confirmations used (or bind confirmation to a cart version).

### F3 low, NEW: schema-level errors give no next step and no code
- place_order with confirmation_id as number, null, array, object, or 5000 chars -> `SDK_INPUT_VALIDATION` text only ("expected string, received number at confirmation_id"); no mention of preview_order. 5 of 13 garbage forms. (Coded errors for string forgeries all mention preview_order.)
- PLAN §9 says SDK text is accepted for wrong types, so this is contract drift only. Fix: wrap with the standard {code: VALIDATION_ERROR, message + next step}.

### F4 low, NEW: `dish_id` "R001" (and other non-`D\d{4}` strings) -> schema error, not DISH_NOT_FOUND
- add_to_cart `{dish_id:"R001"}` -> SDK_INPUT_VALIDATION ("dish_id looks like D0001"). `"D9999"`, `"xyz"`, `""`, `"D0001' OR 1=1 --"` all gave DISH_NOT_FOUND or schema errors. Inconsistent but safe, cart unchanged in all 6 cases.

### F5 low, NEW: `eta_remaining_minutes` is scaled by SIM_SPEED, `eta_minutes` is not
- Any order under SIM_SPEED=20: eta_minutes 19-71 but eta_remaining_minutes 1-4 at placement (checked as ceil(real remaining / 60 s), 66 checks pass). Demo-only inconsistency; no effect at SIM_SPEED=1.

### F6 low, NEW: concurrent add_to_cart responses do not show their own serialised state
- 10 parallel `add_to_cart(D0001, qty 1)` from qty 1: OK responses showed qty `[9,9,9,9,9,9,9,10,11,11]`, final 11. From 15: all five OK responses showed 20. Final cart and counts are right (never above 20: 3 of 3 rounds 5 OK + 5 INVALID_QUANTITY; 19 -> 1 OK + 9 INVALID). Only the returned snapshot is read after other writers commit. Fix: build the response from the transaction's own state.

### F7 low, NEW: small silent behaviours worth documenting
- `add_to_cart` mode "set" qty 0 for a dish not in the cart -> OK (no-op, no warning). Same for a dish of another restaurant while the cart is non-empty (cart kept).
- `replace_cart=true` with a dish from the SAME restaurant does not clear the cart (adds to it). Safe, but the name suggests clearing.
- `quantity:"2"` (string) is coerced and accepted; `mode:"SET"` accepted; `dish_id:" D0002 "` accepted; padded confirmation id accepted (trimmed).

### Known issues confirmed
- K4 (known): place_order with no `confirmation_id` reaches the service and returns CONFIRMATION_INVALID (not a schema error). 1 of 1.
- K6 (known): ORDER_NOT_FOUND message says "or list the user's orders" and no such tool exists. Seen on every unknown/other-user id (14 of 14).
- K7 (known), K9 (known): not measured here beyond the observation that add_to_cart/preview/place calls are 1-3 s under load.
- K12 (known): a Mumbai closed-restaurant dish for a Bengaluru user returns CITY_MISMATCH (priority CITY_MISMATCH > RESTAURANT_CLOSED); consistent with the get_menu priority rule.

## What passed (selected, with counts)
- Cart: default qty 1; add accumulates (1+2=3); set; set 0 removes and empties restaurant/eta; edges 0, -1, 21, 2.5, 1e9, set -1/21/2.5 -> INVALID_QUANTITY with cart unchanged (13/13); "lots", null, true -> schema error; add past 20 rejected and qty kept at 20; MULTI_RESTAURANT_CART; failed replace_cart (qty 21, qty 0, unknown dish, closed dish, allergen dish) never clears the cart (5/5); R013 and another closed Bengaluru restaurant -> RESTAURANT_CLOSED; Mumbai dish -> CITY_MISMATCH, also with replace_cart; veg user + nonveg dish -> DIET_CONFLICT; peanut -> ALLERGEN_CONFLICT; extra `address` keys ignored, preview address = city centre; ETA = max prep + ceil(haversine x 1.3 / 20 x 60) matched my key in every cart.
- Lifecycle at SIM_SPEED=20 (3 s/min), orders with ETA 19, 21 and 71 min: ACCEPTED, PREPARING, OUT_FOR_DELIVERY, DELIVERED each first seen within -0.5 s .. +0.9 s of placed_at + offset (poll RTT 0.8-1.1 s). Timeline `at` equals offsets to 5 ms, done flags consistent, eta_remaining never increases, 0 at DELIVERED.
- Cancel: PLACED (6 server-timed runs, 1.3-2.4 s after placed_at), ACCEPTED, PREPARING -> CANCELLED, timeline ends CANCELLED, eta_remaining 0, cancelled_at set; OUT_FOR_DELIVERY and DELIVERED -> CANNOT_CANCEL with the order left unchanged; double cancel returns CANCELLED again with the same cancelled_at; stays CANCELLED after the old ETA; unknown, malformed, empty (schema) and other-user ids -> ORDER_NOT_FOUND with no restaurant/dish name leaked.
- Forgery: "", "fake", random uuid, nil uuid, SQL strings, whitespace, missing -> CONFIRMATION_INVALID; other user's valid id -> CONFIRMATION_INVALID (also when already used, so no leak) and does not burn the owner's id; used -> CONFIRMATION_USED; after expiry (300.3 s) -> CONFIRMATION_EXPIRED while a sibling preview placed at 240 s worked; expiry is real time, not scaled by SIM_SPEED. CART_CHANGED for +1 qty, set 2, extra dish, emptied cart, swapped dish, replace_cart to another restaurant (6/6); the id is not burned by CART_CHANGED and works after the cart is restored; changed-and-back places (same hash). Each failure: cart untouched and no order (track_order says ORDER_NOT_FOUND).
- Concurrency: 3 of 3 bursts of 10 parallel place_order with one id: exactly 1 OK + 9 CONFIRMATION_USED, one order only (cancelled it, latest unchanged); 6 previews of one cart placed in parallel: 1 OK + 5 CART_CHANGED; 10 parallel cancels: 10 OK; restaurant race: one restaurant only in the cart (2 of 2).
- Reconfirm grid: preview flags (over_budget, requires_reconfirmation, reasons order [OVER_BUDGET, HIGH_VALUE]) and place codes all matched: total == budget passes, budget+1/+2 -> OVER_BUDGET, ₹2000 passes (budget 2500), ₹2001 -> HIGH_VALUE, both -> HIGH_VALUE with "budget" in the message; id stays usable after a rejection (rejected twice, then user_reconfirmed=true on the same id places); user_reconfirmed=true when not needed still places.

## Not tested
- Confirmation id aged 4:59 vs 5:00 at the exact boundary (only 240 s and 303 s checked).
- Ordering at a restaurant that closes between preview and place (cannot change is_open from outside).
- Budgets other than 150/500/2500; exact ₹150 total (unreachable).
- Hidden second orders could only be detected through track_order (there is no list-orders tool).

## Rerun
```
pnpm exec tsx scripts/campaign/c-orders/c1-cart.ts          # ~5 min
pnpm exec tsx scripts/campaign/c-orders/c2-lifecycle.ts     # ~4 min (parallel scenarios)
pnpm exec tsx scripts/campaign/c-orders/c2-lifecycle.ts placedOnly
pnpm exec tsx scripts/campaign/c-orders/c3-forgery.ts       # ~4 min
pnpm exec tsx scripts/campaign/c-orders/c4-concurrency.ts   # bursts of 10
pnpm exec tsx scripts/campaign/c-orders/c5-reconfirm.ts     # ~2 min
pnpm exec tsx scripts/campaign/c-orders/c0-expiry.ts        # ~5.5 min wall, run in background
pnpm exec tsx scripts/campaign/c-orders/merge.ts            # writes C-orders.results.json
```
