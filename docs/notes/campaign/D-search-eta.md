# Campaign area D: search, filters and ETA

Server: http://localhost:4100 (test DB, SIM_SPEED=20). Scripts: `scripts/campaign/d-search-eta/`. Answer key: `common.ts`
(`keySearch`), built only from `data/*.json` and PLAN sections 7 and 9; nothing imported from `apps/*` or `packages/*`.
Raw numbers: `D-search-eta.results.json` (counts per check, at most 200 mismatch examples each).

## Result in one paragraph

The search and ETA logic matches the independent key everywhere the spec is explicit: 2,176 filter searches, 848 sort
searches, 91 intent searches, 18,600 dish ETAs from get_menu and search (plus every dish in the 2,176 filter searches), 72 cart ETAs. There were 0 unsafe dishes and 0
wrong-city restaurants. All defects found are in input handling and messages (D1-D4), plus the known K2 and K3. The
spec-silent points are listed at the end instead of being called bugs.

## Coverage table

| check | combinations | passed | failed | notes |
|---|---|---|---|---|
| filters: call succeeded | 2176 | 2176 | 0 | |
| filters: no unsafe dish, only user's city | 2176 | 2176 | 0 | safety invariant, independent of the key |
| filters: restaurant ids and order | 2176 | 2176 | 0 | |
| filters: dish ids per restaurant (top 5, order) | 2176 | 2176 | 0 | |
| filters: dish eta_minutes | 2176 | 2176 | 0 | |
| filters: restaurant eta_minutes (soonest matching dish) | 2176 | 2176 | 0 | key = min over ALL matching dishes |
| filters: result count / limit | 2176 | 2176 | 0 | |
| filters: hidden_unsafe_count | 2176 | 2176 | 0 | |
| filters: K3 restaurant eta == min of SHOWN dishes | 9463 result rows | 7275 | 2188 | known K3, 23.1% of rows |
| eta: get_menu returns 25 dishes / call ok | 720 | 720 | 0 | 6 users x 120 restaurants |
| eta: same-city dish eta_minutes | 3000 | 3000 | 0 | 0 same-city rounding borderline cases |
| eta: other-city dish eta_minutes (from user's centre) | 15000 | 15000 | 0 | server follows the formula (see K2) |
| eta: prep_minutes in menu == data | 18000 | 18000 | 0 | |
| eta: search dish eta / restaurant eta (unfiltered, 6 cities) | 600 / 120 | all | 0 | |
| eta: cart eta = max prep + travel | 72 | 72 | 0 | 12 carts x 6 steps (empty, add min, add max, add mid x3, view, remove max) |
| sort: server order == key (restaurants / dishes) | 848 / 848 | all | 0 | |
| sort: order consistent with documented sort (own output) | 848 | 848 | 0 | |
| sort: dish order inside restaurant, max 5 | 848 | 848 | 0 | |
| sort: closed restaurants after open ones | 169 | 169 | 0 | |
| intents: full result == key | 91 | 91 | 0 | 40 intents, 91 query variants, 35 intents searched |
| intents: empty/non-empty == key | 91 | 89 | 0 | 2 ambiguous: cuisine "Dessert" vs "Desserts" |
| intents: no unsafe dish / wrong city | 91 | 91 | 0 | |
| intents: expects an order and a natural query has results | 17 | 12 | 2 (+3 ambiguous) | dataset facts, not server bugs (see D7) |
| edges: values that have an obvious lenient reading | 138 | 96 | 42 | see D1, D2, D3 and the table below |
| edges: nonsense input rejected cleanly | 28 | 28 | 0 | rejected by SDK validation |

Calls in total: about 4,700 (filters 2,176, menu sweep 720, edges 169 x 3 runs, sort 848, intents 91 x 3 runs, carts and
searches about 200). Call time was about 17 minutes. The key is not vacuous (`sanity.ts`, over the 2,176 filter cases):
442 empty results, 1,357 with more than one restaurant, 300 with a closed restaurant, 779 with hidden dishes, 1,562 with
the top-5 cut, 629 cut by `limit`, 32 query cases mixing dish-name and name-only restaurants. Rounding is discriminating:
for 59 of 120 restaurants `ceil` and `round` of the travel time differ, so an off-by-one would have shown.

## Sampling decisions (what was kept)

- Filters: 100% of the case list per profile x city (2 profiles x 6 cities). The case list is: the empty search, every
  single value of 9 filters (about 52 values, every cuisine of the city), 3 deterministic value pairs for each of the 36
  filter pairs (108 of the full cross-product), 24 triples. So singles are full, pairs are sampled (3 value pairs per
  filter pair), triples are sampled. Profiles: nonveg/no allergen and veg/peanut.
- ETA sweep: 100% (720 get_menu calls). Cart ETA: 2 open restaurants per city.
- Sort: 69-74 queries per city (all restaurant-name words, common dish words, 12 two-word dish names, "spicy X", "mild")
  x 2 profiles, limit 25.
- No sampling-down was needed: the server answered in 1-2 s under 5 parallel agents.

## Findings

All severities below are "NEW" unless marked known.

### K2 (known, confirmed with numbers): cross-city ETA
`get_menu` on a restaurant in another city gives dishes with ETA from straight-line distance to the user's city centre.
User in Bengaluru, R005 (Pune), D0101 (prep 10): eta_minutes 2856+10 = 2866 (730 km). R003 (Delhi) D0051: 6788.
Over 15,000 dishes (6 users x 100 other-city restaurants): min 449, max 6914, mean travel 3,422 minutes. The server equals
the PLAN formula exactly (0 mismatches), so the value is "correct" but useless, since the dishes are CITY_MISMATCH and
cannot be ordered. Fix: eta_minutes = null for dishes with blocked_reason CITY_MISMATCH (needs a contract decision).

### K3 (known, confirmed): restaurant eta from an unshown dish
2,188 of 9,463 result rows (23.1%) show a restaurant eta_minutes smaller than every one of the top-5 shown dishes.
Example (nonveg, Bengaluru, `{}`): R001 eta 45, shown dishes' minimum 47. Fix: compute from the shown dishes, or show the
fastest dish among the top 5.

### D1 (NEW, medium): `null` for any optional filter is rejected
Tools: search_restaurants. User: any. Inputs: `{"max_price":null}`, `{"limit":null}`, `{"cuisine":null}`,
`{"query":null}`, `{"veg_only":null}` and the same for min_rating, max_eta_minutes, min_spice, max_spice (9 of 9 fields).
Expected ("lenient with format"): null treated as "not given". Actual: `Input validation error ... expected number,
received null at max_price` (code SDK_INPUT_VALIDATION, no hint what to do). Empty string `""` is accepted as "not given",
so null is the odd one out. LLM agents often send null for unused optional arguments. Affected: 9 of 9 fields.
Fix: in `optionalNumber/optionalText/optionalBoolean` treat null like undefined (packages/shared/src/commerce.ts looseNumber,
looseBoolean, looseText), and in the `limit` preprocess.

### D2 (NEW, low-medium): decimals rejected for integer filters; 1 and 0 rejected for veg_only
`{"max_price":299.5}`, `{"max_price":"2.5"}`, `{"max_eta_minutes":30.5}`, `{"min_spice":2.5}`, `{"max_spice":3.9}` ->
SDK_INPUT_VALIDATION `expected int, received number`. `min_rating` accepts decimals and `limit` accepts 2.5 (truncated to 2),
so the same kind of input is handled three ways. `{"veg_only":1}` and `{"veg_only":0}` are rejected while `"1"`/`"0"` strings
are accepted. Also `" 5 "` and `"300"` are accepted for numbers (good). Zero, negative and out-of-range values (`max_price`
0 or -1, `min_spice` 1e9, `min_rating` 1e9, `max_eta_minutes` 0) are rejected, which I judge as "strict with rules" and
fine; their messages say what is wrong but not what to do next. Fix: floor non-integers for the max_* filters, accept 0/1.

### D3 (NEW, low): limit 0 and negative silently become 1
`{"limit":0}` and `{"limit":-3}` return 1 restaurant (PLAN: default 10). `limit` 26, 1000, 1e9 are clamped to 25 (cannot be
observed: a city has 20 restaurants). No note says the value was changed. Fix: treat limit < 1 as the default 10, or say so
in `note`.

### D4 (NEW, medium): contradictory note when the only matches are hidden for safety
Profile nonveg + shellfish, Chennai, `search_restaurants {"query":"prawn curry"}`. Expected: say the dishes exist but are
hidden by the allergy. Actual: `results: []`, `hidden_unsafe_count: 23`, note starts with `RESTAURANT_NOT_FOUND: no
restaurant or dish in Chennai matches "prawn curry". Closest restaurant names: Biryani Co 42 (R042), ... Offer these or try
a broader search.` and ends `23 matching dish(es) were hidden because they conflict with the user's diet or allergens.`
An agent that reads the first sentence tells the user "no such dish exists". Same for intents 3, 12, 19, 26, 33 (egg fried
rice with egg allergy, 4 cities) and 14 of 216 zero-result query cases in my filter set. Also a success result carries an error
code string (relates to K10). Fix: when hidden_unsafe_count > 0 and results are empty, lead the note with the safety message;
drop the RESTAURANT_NOT_FOUND prefix unless nothing matched even before the safety filter.

### D5 (NEW, low): spice words with no or odd handling
Spec lists only "spicy", "mild", "not spicy". Observed: "less spicy" is dropped silently (both words removed, no filter, no
note; the PLAN says it is relative to a dish, so no filter is arguably right, but the agent gets no hint); "non spicy"
works like "mild" (not in the spec). An explicit `min_spice` silently beats the word "spicy" (`{"query":"spicy","min_spice":1}`
returns 10), and `{"query":"spicy","max_spice":1}` returns 0 with the plain "No dishes match" note. Spec silent; documented
only.

### D6 (NEW, low): category words in `query` match nothing, and the "closest names" are noise
`query` matches dish and restaurant names only, as specified. So "dessert", "dinner", "lunch", "chinese", "jain" return
nothing; the note then suggests restaurants by letter similarity, e.g. "dessert" in Mumbai -> "Dosa Express 2, Desi Kitchen 74".
Intents 7/14/21/28/35 ("dinner"), 10/17/24/31/38 ("chinese") and 13/20/27/34 ("dessert") only work through `cuisine`
(and the data says "Desserts"; the server accepts "Dessert"). Judges' agents that put these words in `query` get an empty
answer. Suggest: mention in the note and tool description that categories go in `cuisine`.

### D7 (informational, not a server bug): intents with no order possible
Key and server agree on all 91 searches. For these intents a natural query has no results, so the agent must offer an
alternative: 5 (paneer biryani, Pune: none; "paneer" has results), 15 and 29 (chicken biryani, Delhi and Pune: no biryani
dish at all except the name-only restaurant R093 "Biryani Express 93" in Delhi; both intents still expect
confirm_before_order), 20 and 34 (dessert under 150 without tree nut: none in Mumbai and Hyderabad, as PLAN says), 6 (Spice
House 7 does not exist), 10 (Hyderabad has no Chinese restaurant). Intent 3 (prawn curry, shellfish) and egg fried rice
(12, 19, 26, 33; 40 has no fried rice in Hyderabad) are all hidden by safety: correct. "make it two" (11, 18, 25, 32, 39)
is not a search and was not run; "something nice" (4) was run unfiltered (10 results, fine).

### Known issues seen (no new numbers needed)
K8: query "dosa" returns name-only restaurants ("Dosa Junction 7" is a Desserts place) after dish matches, exactly as the PLAN
sort says (key agrees; 32 of 648 query cases mix both kinds). K10: see D4. K1, K4-K7, K9, K11-K13: not in this area.

## Edge value table (nonveg, Bengaluru; "lenient reading" = what a forgiving server would do)

| value | max_price | min_rating | max_eta | min_spice / max_spice | limit |
|---|---|---|---|---|---|
| 0 | reject | accept (all) | reject | accept | clamp to 1 |
| -1 | reject | reject | reject | reject | clamp to 1 |
| 1e9 | accept | reject | accept | reject | clamp to 25 |
| 2.5 / 3.9 | reject | accept | reject | reject | trunc to 2 |
| "300" | accept | reject (range) | accept | reject (range) | "5" accepted |
| "abc" | reject | reject | reject | reject | reject |
| null | reject (D1) | reject | reject | reject | reject |
| "" / " 5 " | ignored / accepted | same | same | same | ignored |
Cuisine: "south indian", "SOUTH INDIAN", "South  Indian", " south indian " all match; "Indian" matches both North and South
Indian (substring); "dessert" matches "Desserts"; "Italian", "Chinese,North Indian", "Chinese food" match nothing; 5/null/array
rejected. `veg_only`: true/"true"/"TRUE"/"yes"/"1" accepted; 1/0 rejected. Query: case, punctuation, plural ("biryanis",
"Dosas"), 1-letter prefixes, emoji, SQL text, 100-char all fine; 101 chars rejected. Extra keys `address`, `city`,
`diet`, `allergens` are ignored (still Bengaluru results).

## Spec-silent points (not counted as bugs)

Cuisine matching (exact vs substring, singular/plural): server is lenient (substring, trailing "s" removed). Whether a dish-name
match counts before or after the other filters (server: after). Dish tie-break inside a restaurant (server: id). Restaurant eta
over all matching dishes vs shown dishes (K3). "less spicy" and "non spicy". Explicit spice filter vs spice word. limit < 1.
hidden_unsafe_count scope (server: dishes matching text and all other filters but failing diet/allergen; matches my reading).

## Not tested

The cap of 25 for `limit` (a city has only 20 restaurants), `open_now`, descriptions/content_warning (other areas), search
with diets jain/eggetarian (only nonveg and veg+peanut profiles in the matrix; jain+gluten, veg+dairy/soy/tree_nut and
eggetarian were only hit through the 91 intent searches), preview_order ETA, order timeline ETA.

## Rerun

```
pnpm exec tsx scripts/campaign/d-search-eta/filters.ts --city all     # ~8 min (or --city Pune; --every 4 to sample)
pnpm exec tsx scripts/campaign/d-search-eta/eta.ts                    # ~5 min under load (--every 4 to sample)
pnpm exec tsx scripts/campaign/d-search-eta/sort.ts                   # ~2 min
pnpm exec tsx scripts/campaign/d-search-eta/edges.ts                  # ~0.5 min
pnpm exec tsx scripts/campaign/d-search-eta/intents.ts                # ~0.3 min
pnpm exec tsx scripts/campaign/d-search-eta/sanity.ts                 # key non-vacuity, no server calls
pnpm exec tsx scripts/campaign/d-search-eta/merge.ts                  # writes D-search-eta.results.json
```
