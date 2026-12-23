# Area E: protocol, auth, isolation, robustness, performance

Server: http://localhost:4100 (SIM_SPEED=20, campaign JWT secret). 919 checked combinations, 914 passed, 5 failed (all 5 are findings below; E1 and E2 are known, counted as 3 failures because K4 trips two checks). No critical or high findings. Nothing returned a 5xx, a stack trace, SQL text or a DB URL.

Scripts (`scripts/campaign/e-protocol/`): `auth.ts`, `eval-token.ts`, `isolation.ts`, `robust.ts`, `tools-list.ts`, `perf.ts`, `merge.ts` (builds `E-protocol.results.json`), plus three small probes (`probe-limit.ts`, `probe-ctx.ts`) and `common.ts`. Answer key: PLAN §7-§10 only; no app or shared-package imports. Forged tokens are signed with node:crypto from the campaign secret file (never printed or written).
Rerun all: `for f in auth eval-token isolation robust tools-list; do pnpm exec tsx scripts/campaign/e-protocol/$f.ts; done; pnpm exec tsx scripts/campaign/e-protocol/merge.ts` (isolation about 3 min, robust about 5 min under load). Perf: `pnpm exec tsx scripts/campaign/e-protocol/perf.ts` (set `PERF_NOTE="alone"`).

## Coverage

| Check | Combinations | Passed | Failed |
|---|---|---|---|
| 1 Auth rejections on /mcp (22 attacks incl. expired, unknown user, alg none, 1-char signature flip, query string, tampered payload, HS512, no sub, 50k header) | 22 | 21 | 1 |
| 1 Valid spellings accepted (Bearer / bearer / BEARER / two spaces) | 4 | 4 | 0 |
| 1 Auth before body parsing, REST /api/me bad signature, CORS preflight | 3 | 3 | 0 |
| 2 /api/eval/token: diet, city, allergen, budget, extra keys, transport variations | 102 cases | 102 | 0 |
| 2 Profile read back through user_context for accepted inputs | 56 | 56 | 0 |
| 2 All 40 dataset intent profiles | 40 | 40 | 0 |
| 3 Isolation (6 city pairs A/B/C, all 8 tools, id variants: upper/lower/padded) | 288 | 288 | 0 |
| 4 Raw protocol (malformed JSON-RPC, batch, 405, 413, headers, paths, burst of 10) | 51 | 50 | 1 |
| 4 Hostile strings (17 SQL/XSS/null-byte/emoji + 3 long values) x 7 id/query args | 140 | 140 | 0 |
| 4 Search odd inputs, wrong types and odd args on all tools, address key ignored | 79 | 79 | 0 |
| 5 tools/list (names, annotations, schemas, required consistency, instructions) | 131 | 128 | 3 |
| 6 Performance | 8 tools x 20 calls | see below | |

No sampling was needed (everything planned ran). Isolation uses 6 pairs (one per city); profiles differ (nonveg vs veg+peanut) and B holds an identical cart to A's.

## Findings

All severities are medium or low. Only K-labelled items are already known.

**E1 (K4, medium)** `place_order` schema marks `confirmation_id` optional while the description says REQUIRED. Repro: `tools/list`; or place_order `{}` with any user returns `CONFIRMATION_INVALID` instead of a validation error. Affected: 1 tool, 2 checks (REQUIRED<=>schema, K4 check). Fix: make it required in the shared zod schema.

**E2 (K10, low)** `search_restaurants.outputSchema.properties.note.type = ["string","null"]` (a JSON-Schema type array). 1 of 8 output schemas; add/get_menu/view_cart/track_order use `anyOf` with `null` instead. Fix: use `anyOf` or make note an always-present string.

**E3 (NEW, medium)** Queries that contain no ASCII letters or digits are treated as "no query" and return the default top 10 as if they matched, with `note: null`. Repro: user nonveg, Bengaluru; `search_restaurants {"query":"पनीर"}` (also "🍕🍔", "%", "_", "...", "!!!", "-") returns 10 restaurants. Expected: no match plus a note, as "xyzzy" gets (0 results and "closest names"). Affected: 7 of 7 such probes. Fix: if a non-empty query tokenizes to nothing, return zero results and the standard no-match note.

**E4 (NEW, low)** `search_restaurants.limit` is clamped silently instead of rejected: 0 and -1 give 1 result, 26 and 1e9 give 25, 2.5 gives 2. Description says 1-25. Other numeric args (min_spice 9, max_price -5, max_eta 0) are rejected with SDK_INPUT_VALIDATION. Fix: validate limit as an integer 1-25.

**E5 (NEW, low)** Malformed JSON-RPC gets the wrong code: `id` as object/array/null, `params` as string/array/null, or an unknown top-level key (e.g. `pad`) return HTTP 400 with error code -32700 "Parse error: Invalid JSON-RPC message". Spec says -32600 Invalid Request. This is SDK behaviour (not our code). Also `[]` (empty batch) returns 202 with no body; should be 400. Affected: 8 raw cases. Fix: none needed in app code; document, or pre-validate in the route.

**E6 (NEW, low)** Unknown tool name returns a tool result (`isError`) with text `MCP error -32602: Tool <name> not found`, no {code,message} JSON and not in the 19 codes. It echoes the name. Fix: low priority; acceptable per SDK.

**E7 (NEW, low)** An Authorization header over about 16 KB gets Node's own HTTP 431 with an empty body (no `{code:"UNAUTHORIZED"}`, no WWW-Authenticate). Tested with 50k. Not exploitable. Fix: none, or set a smaller `maxHeaderSize` plus handler.

**E8 (NEW, low)** Error messages echo hostile input verbatim (45 of 140 hostile-string error texts), e.g. `ORDER_NOT_FOUND: There is no order '; DELETE FROM carts; -- for this user.` Only the caller sees it and no query runs, but an agent reading it sees attacker-chosen text in tool output. Fix: truncate ids to about 40 chars and strip quotes/newlines before echoing.

**E9 (NEW, low)** `track_order {order_id:""}` is treated as omitted and returns the latest order (or "no orders yet") rather than a validation error. `get_menu {restaurant_id:"r001"}` and `" R001 "` are accepted (lenient by design). `add_to_cart {replace_cart:"yes"}` is accepted as ok (string coerced). Fix: optional; reject empty strings.

**E10 (K6, K11 info)** Seen again: ORDER_NOT_FOUND message says "list the user's orders" (no such tool).

**E11 (info, medium) Performance under load.** See table. `add_to_cart` is the slowest (p50 about 4.3 s here against about 1.6 s alone), consistent with K7 (about 17 DB round trips). These numbers were taken while four other agents were hitting the same server, so they are inflated; the lead should rerun `perf.ts` alone.

## Things that passed (no finding)

- Auth: every attack returned 401, `WWW-Authenticate: Bearer`, `{code:"UNAUTHORIZED"}` and a message pointing to `/api/eval/token`. Expired token, unknown user id, alg none (3 forms), HS512, tampered payload, token only in query/cookie/X-Api-Key all rejected. Lowercase `bearer` is accepted (RFC-legal). Auth runs before body parsing (bad JSON or 200 KB body without a token gives 401).
- /api/eval/token: all aliases normalised as PLAN §8 (Veg/VEG/non-veg/Non Veg/egg/Jain; Bangalore/Bombay/New Delhi/Madras; peanuts/nuts/milk/Dairy; unknown allergen kept lowercased). Unknown city (Gurgaon, Kolkata) gives 400 VALIDATION_ERROR listing all 6 cities. Budget: missing, null and "" give 500; "300" gives 300; -5, 0, "abc", true, "-5", [300] give 400; 1e9 and 2.5 give 400 (max 1,000,000, integers only). `address`, `is_admin`, `user_id` keys ignored. 200 and 100 KB+ bodies give 413 VALIDATION_ERROR. Invalid JSON, empty body, `[]`, `null`, form-encoded give 400. Content-Type is ignored (text/plain and none accepted; documented). Output is exactly `{"token"}` in all 56 accepted cases. Strings for allergens ("peanut", "peanuts, milk") are accepted and normalised. Informational: a typo allergen like "peenut" is kept and enforces nothing (unknown ones are kept lowercased per spec).
- Isolation: B never saw A's cart, confirmation (unused or used; always `CONFIRMATION_INVALID`, so no existence oracle, and A's confirmation stayed usable afterwards), orders (track and cancel always `ORDER_NOT_FOUND`, identical to a nonexistent id; A's order was not cancelled), or latest order (B's no-argument track returned B's own order even though A's was newer; a fresh user got ORDER_NOT_FOUND). `user_context` always the caller's own.
- Robustness: no 5xx anywhere; GET/DELETE give 405 + Allow + JSON-RPC error; body over 100 KB (103 KB, 1 MB) gives 413 JSON-RPC error and 95 KB is accepted; missing or JSON-only Accept gives 406; wrong Content-Type gives 415; PUT/PATCH give 404 NOT_FOUND; unknown paths 404. JSON batch works (200 array). A burst of 10 concurrent requests all succeeded. Null bytes, 100 KB ids, 5,000-char queries, SQL-ish text, emoji, Hinglish ("paneer wala kuch spicy 🌶️" gives 0 results and a note): no 5xx, no leak, tables intact afterwards. Extra `address`/`delivery_address` keys on add_to_cart, preview_order and place_order are ignored (delivery_address unchanged, not in the order).
- tools/list: exactly the 8 names; all annotations match PLAN §9; no `type` arrays in any input schema (one output schema, E2); no tool has address/profile inputs; descriptions and schemas agree on REQUIRED for 17 of 18 properties (the exception is E1); all 15 PLAN §9 items found in the instructions (1,399 chars).

## Performance (20 sequential calls per tool, one fresh user, under load from the other agents)

| tool | n | p50 ms | p95 ms | max ms |
|---|---|---|---|---|
| search_restaurants | 20 | 1545 | 5075 | 7122 |
| get_menu | 20 | 1056 | 1469 | 2410 |
| add_to_cart | 20 | 4320 | 5198 | 5215 |
| view_cart | 20 | 1288 | 1387 | 1533 |
| preview_order | 20 | 1585 | 3190 | 3543 |
| place_order | 20 | 1854 | 2627 | 3314 |
| track_order | 20 | 1707 | 3180 | 3469 |
| cancel_order | 20 | 1172 | 2969 | 3264 |

Raw: `docs/notes/campaign/E-perf.json`. Zero errors. A first run showed 20 `CANNOT_CANCEL` because orders placed minutes earlier had passed OUT_FOR_DELIVERY under SIM_SPEED=20; the script now places a fresh order before each timed cancel (a script bug, not an app bug).

## Not tested

- CORS beyond the preflight; HTTP/2; slowloris and rate limits; token expiry exactly at the boundary; tokens for deleted users (only never-existing ids were forged).
- Concurrent double place_order with the same confirmation (other areas); the eval-user city-centre address (needs the ETA key).
- GET /mcp SSE, session ids (the server is stateless by design).
