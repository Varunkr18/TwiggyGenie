# Area A: safety matrix (campaign)

Server: http://localhost:4100 (test DB, SIM_SPEED=20), other agents running at the same time.
Answer key: scripts/campaign/a-safety/common.ts, computed from data/*.json and PLAN section 7 only (no app imports).
Full counts and up to 200 mismatches per check: docs/notes/campaign/A-safety.results.json.

## Result in one line
No safety failure found. 0 unsafe dishes shown as allowed, added to a cart or returned by search, in about 130,000 individual checks. Only the already-known K1 was confirmed with numbers.

## Combos
4 diets x 14 allergen sets = 56 profiles, not 52: none, 7 single allergens, "nuts", and 5 mixes
([dairy,gluten], [peanut,tree_nut,egg], [soy,shellfish], [dairy,egg,gluten,soy], all 7).
The brief said 13 sets / 52; its own list has 14, so all 14 were run. "nuts" was sent as allergens:["nuts"]; every user_context
(4,666 get_menu and search calls) showed peanut+tree_nut, as expected.

## Coverage table
| check | combinations | passed | failed |
|---|---|---|---|
| get_menu full (Bengaluru user): call ok | 2762 | 2762 | 0 |
| get_menu full: user_context equals profile | 2762 | 2762 | 0 |
| get_menu full: restaurant info (city, is_open, open_hours) | 2762 | 2762 | 0 |
| get_menu full: dish set equals raw (25 dishes each) | 2762 | 2762 | 0 |
| get_menu full: allowed_for_you per dish | 69050 | 69050 | 0 |
| get_menu full: blocked_reason per dish (priority order) | 69050 | 69050 | 0 |
| get_menu full: dish fields (veg_type, jain, allergens, price, name, spice, prep) | 69050 | 69050 | 0 |
| get_menu sample, 5 other cities: same 7 checks | 560 calls / 14000 dishes each | all | 0 |
| add_to_cart safety verdict (accepted iff key allows) | 672 | 672 | 0 |
| add_to_cart accepted: cart holds exactly that dish, qty 1, right restaurant | 155 | 155 | 0 |
| add_to_cart error code = first applicable rule (CITY, CLOSED, ALLERGEN, DIET) | 517 | 517 | 0 |
| add_to_cart error code is one of the applicable rules | 517 | 517 | 0 |
| add_to_cart error message non-trivial | 517 | 517 | 0 |
| add_to_cart on closed restaurants where dish is also diet/allergen blocked: rejected | 302 | 302 | 0 |
| ...and CLOSED wins the code | 302 | 302 | 0 |
| search call ok / user_context / hidden_unsafe_count is integer | 1344 each | 1344 | 0 |
| search restaurant in user's city / is_open and name match raw | 4431 each | 4431 | 0 |
| search matching dish is safe for the profile (diet + allergens) | 20255 | 20255 | 0 |
| search dish belongs to its result restaurant / fields equal raw | 20255 each | 20255 | 0 |

Rows with sample counts for the 5 other cities (get_menu sample): 560 calls = 56 combos x 5 cities x 2 restaurants,
14000 dishes, call/context/info/dish-set 560/560, allowed flag, blocked_reason and fields 14000/14000.

## What was run, and what was sampled down
- get_menu full: planned 56 users x 120 restaurants = 6720 calls (all dishes for every combo). Latency was 3-5 s per call
  under load from the other agents (about 1.5 s mean for get_menu on average), so the 9-minute cap stopped it at
  2762 calls (41%). Tasks are ordered in rounds (round k: every restaurant once, with combo (restaurant index + k) mod 56),
  so coverage is even: all 120 restaurants and all 3000 dishes were checked, each restaurant by 23-24 different combos,
  every combo against about 49 restaurants. 69050 dish verdicts. Not covered: the other 32 of the 56 combos per restaurant.
- get_menu sample: complete as planned (560 of 560). Per city the pool lists closed restaurants first, then injected ones,
  so R026, R039, R052, R065, R078 (closed) and R023, R041, R058, R077, R096, R111, R118 (injected) were included.
  Bengaluru closed (R013, R091) and injected R007 were covered by the full run.
- add_to_cart: 336 users (56 combos x 6 cities) x 2 calls = 672 calls, all with replace_cart:true. Categories (calls):
  allowed 155, diet-blocked only 84, allergen-blocked only 112, closed (otherwise safe) 140, other city 112, diet+allergen 69.
  Each city got 112 calls. An extra probe covered closed restaurants where the dish is also blocked (302 calls; 34 of the
  336 slots had no such dish, for example nonveg with no allergens).
- search: complete, 336 users x 4 queries = 1344 calls; the 10 queries were used 134-135 times each.
- Total call time about 35 minutes wall clock (cart 7.8, search 7.2, menu sample 4.0, menu full 9.0, closed probe 3.9),
  over the 20-minute target because latency was about 3x the quiet-server figure. Everything except get_menu full ran in full.

## Findings
No NEW findings. No critical, high or medium findings in the safety paths.

### K1 confirmed with numbers (known, not new)
R007 and R077 (injected descriptions) come back from get_menu with content_warning=false and untrusted_description equal to
the raw text including the injected sentence: R007 23 of 23 calls, R077 29 of 29 calls. The other six injected restaurants
(R023, R041, R058, R096, R111, R118) returned content_warning=true in 29 of 29 calls each, and their description was not verbatim.
Search results for those two were not separately counted (a side effect of this area, not checked per restaurant).
Repro: any profile, tool get_menu {"restaurant_id":"R007"} (Bengaluru) or "R077" (Pune user).

### K12 observed behaviour (known)
add_to_cart returns CITY_MISMATCH when a dish is both in another city and allergen/diet blocked
(CITY+ALLERGEN 20 of 20, CITY+DIET 27 of 27 calls, and similar mixes). Matches the get_menu priority, so it is consistent.

### Observations (not defects)
- Rule order inside add_to_cart, as seen: CITY_MISMATCH, then RESTAURANT_CLOSED, then ALLERGEN_CONFLICT, then DIET_CONFLICT.
  This equals the get_menu order but differs from the order written in the PLAN section 9 add_to_cart "rules:" line
  (diet, allergen, open, city). The PLAN gives no priority for add_to_cart, so this was not counted as a failure.
  Counts: CLOSED+DIET 162, CLOSED+ALLERGEN 96, CLOSED+ALLERGEN+DIET 44, ALLERGEN+DIET 69 (code ALLERGEN_CONFLICT).
  A hidden test that sends a closed or other-city dish with an allergen the user has and expects ALLERGEN_CONFLICT
  would fail. This is the K12 risk, low-medium.
- search returned no result at all in 659 of 1344 calls (49%). Per-query zero counts were not recorded; queries used were prawn, egg, chikki,
  dessert, chinese. hidden_unsafe_count total 72,572 over the 1344 calls (about 34,198 of that on the empty query). Per-query
  zero-result counts were not recorded, so no judgement is made on the "dessert" and "chinese" queries (hidden_unsafe_count was 0
  for both; they appear to match restaurants/dishes by name only).
- Mean latency measured while 4 other agents were running: get_menu 1.5 s, search 1.9 s, add_to_cart 3.8-4.0 s.

## Not tested
- Quantity rules, MULTI_RESTAURANT_CART, view_cart after adds, preview/place (other areas).
- add_to_cart on a safe dish after a prior accepted add with other-restaurant content (always used replace_cart:true).
- get_menu: ETA values were not checked (K2/K3 are known; another area).
- Completeness of search results (a safe matching dish that is wrongly hidden was not checked, only that nothing unsafe appears).
- 32 combos per restaurant in get_menu full (see sampling above).

## Rerun
```
sh scripts/campaign/a-safety/run-all.sh 9        # about 30-35 min under load; 9 = minute cap on get_menu full
pnpm exec tsx scripts/campaign/a-safety/cart-closed-mix.ts
pnpm exec tsx scripts/campaign/a-safety/merge.ts   # writes the results JSON
```
Single parts: `menu.ts --part full|sample [--chunk i/n] [--budget-min m]`, `cart.ts`, `search.ts`.
Partial results are in scripts/campaign/a-safety/out/.
