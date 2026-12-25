# Architecture

How Twiggy Genie is built and why. Every claim names the file that shows it. For setup and usage see the
[README](README.md); for the eval method and results see [docs/EVALS.md](docs/EVALS.md). The contract (tool names,
error codes, endpoints) is fixed in [docs/PLAN.md](docs/PLAN.md) §8–§10.

## 1. The system

```mermaid
flowchart LR
  B["Browser"] -->|"httpOnly session cookie"| W
  X["Outside MCP clients<br/>Claude Desktop, Cursor, Inspector, test bots"] -->|"POST /mcp, bearer token"| M

  subgraph WEB["apps/web: Next.js on Vercel (the BFF)"]
    W["Pages and /api routes"]
    GA["Genie agent<br/>packages/agent"]
    W --> GA
  end

  GA -->|"MCP client, the user's own token"| M
  W -->|"REST with bearer token and internal key"| R
  GA -->|"REST: cart pre-fetch"| R
  GA -->|"Responses API"| O["OpenAI"]

  subgraph API["apps/api: Express on Vercel"]
    R["REST /api/*"]
    M["MCP /mcp: 8 tools"]
    S["Services"]
    G["Guardrail module<br/>pure functions"]
    R --> S
    M --> S
    S --> G
  end

  S --> P[("Postgres on Neon")]
```

- **One safety module for everyone.** Genie, Claude Desktop and the judges' bot all reach the data through the same
  services, and the services ask the guardrail module (`apps/api/src/guardrails/`) before they write. Nothing in
  `apps/web` touches the database.
- **Genie is an ordinary MCP client.** `packages/agent/src/genie.ts` opens an MCP connection to our own `/mcp` with the
  logged-in user's token. If Genie works, the MCP server works for anyone. The same package runs in the eval runner
  (`scripts/eval/`), so evals exercise the real agent.
- **The browser never sees the API token.** Login sets `twiggy_session` (httpOnly, secure, SameSite=Lax, 7 days) in
  `apps/web/src/lib/server/session.ts`. Pages and `/api/*` routes in the web app read the cookie on the server and call
  the API.
- **One token type.** The JWT from login, from `POST /api/eval/token` and from `POST /api/demo/guest` works on REST and
  on `/mcp`.
- **Shared types.** `packages/shared` holds the zod schemas and types that the API, the MCP tools and the UI all import,
  so they cannot disagree about a shape.

## 2. Data model

```mermaid
erDiagram
  cities ||--o{ restaurants : "city"
  cities ||--o{ profiles : "city"
  restaurants ||--o{ dishes : "has"
  users ||--|| profiles : "has"
  users ||--o| carts : "one active"
  carts ||--o{ cart_items : "has"
  dishes ||--o{ cart_items : "in"
  users ||--o{ orders : "places"
  restaurants ||--o{ orders : "for"
  orders ||--o{ order_items : "snapshot"
  users ||--o{ confirmations : "gets"
  users ||--o{ tool_calls : "logs"
  users ||--o{ genie_turns : "counts"

  users {
    uuid id PK
    text email "null for guests"
    text password_hash
    bool is_eval_user
    text guest_kind "eval, demo or null"
  }
  profiles {
    uuid user_id PK
    text city
    enum diet "veg, jain, eggetarian, nonveg"
    text_array allergens
    int budget "rupees"
  }
  restaurants {
    text id PK "R001"
    text city
    bool is_open
    text description "untrusted"
  }
  dishes {
    text id PK "D0001"
    text restaurant_id
    enum veg_type "veg, egg, nonveg"
    bool jain_friendly
    text_array allergens
    int price
    int prep_minutes
  }
  carts {
    uuid id PK
    uuid user_id "unique"
    text restaurant_id
    int version "+1 on every write"
  }
  confirmations {
    uuid id PK
    uuid user_id
    text cart_hash
    int cart_version
    int total
    timestamptz expires_at
    timestamptz used_at
  }
  orders {
    uuid id PK
    uuid user_id
    int total
    int eta_minutes
    int prep_minutes
    timestamptz placed_at
    timestamptz cancelled_at
  }
```

The schema is `apps/api/src/db/schema.ts` (Drizzle); migrations are in `apps/api/drizzle/`.

- **Ids from the dataset are kept exactly** (`R001`, `D0001`). Money is integer rupees; times are `timestamptz`.
- **One cart per user** (`carts.user_id` is unique). `carts.version` goes up by one on every cart write; a confirmation
  stores it.
- **`order_items` is a snapshot** (name and unit price at order time). References from orders to restaurants and dishes
  are `RESTRICT`; rows a user owns cascade with the user.
- **Checks in the database:** price above 0, spice 0–5, rating 0–5, price band 1–4, quantity 1–20, and a Jain-friendly
  dish must be veg.
- **`users.guest_kind`** says which route made a guest (`eval` from `/api/eval/token`, `demo` from `/api/demo/guest`),
  so cleanup and the daily caps can tell them apart. A check ties it to `is_eval_user`.
- **`tool_calls`** is an audit log of every MCP tool call (tool, arguments, result code, duration). **`genie_turns`** has
  one row per chat turn, with tokens and estimated cost, and drives the chat limits.
- **Every query on carts, orders and confirmations is filtered by the logged-in user id** (for example
  `placeOrder` and `findOrder` in `apps/api/src/services/orders.ts`). Another user's order id or confirmation id gets the
  same answer as one that does not exist.

## 3. Placing an order

```mermaid
sequenceDiagram
  actor U as User
  participant G as Genie - web app, gate in code
  participant M as /mcp and services
  participant D as Postgres

  U->>G: "a veg biryani under 300"
  G->>M: search_restaurants
  M-->>G: dishes (unsafe ones already hidden)
  G->>M: add_to_cart (dish id)
  M->>D: guardrails, then write cart, version + 1
  G->>M: preview_order
  M->>D: insert confirmation (cart hash, version, total, expires in 5 min)
  M-->>G: confirmation_id, total, ETA, address from profile
  G-->>U: "Here's your order. Shall I place it?"
  U->>G: "yes"
  Note over G: gate: preview in an earlier turn, latest id, explicit yes
  G->>M: place_order (confirmation_id)
  M->>D: one transaction: consume confirmation, check cart hash and version, write order
  M-->>G: order id, status PLACED, ETA
  G-->>U: "Order #3A3289 is placed"
```

If the total is over the budget or above ₹2,000, `place_order` fails with a re-confirmation code. Genie asks again, and
only after a second yes sends `user_reconfirmed: true`. The transaction rolls back on that error, so the same
confirmation id still works.

## 4. Guardrails in code

All of these are pure functions in `apps/api/src/guardrails/`. Services load data, call them, then write. The same
functions run for REST and MCP, so there is no path around them. The unit tests are in `guardrails.test.ts`,
`safety-matrix.test.ts` and `description.test.ts`.

| Rule | Where | What happens |
|---|---|---|
| **Allergens** | `dishViolation` in `dish.ts` | A dish whose allergens intersect the profile's is refused with `ALLERGEN_CONFLICT`. Checked first, before diet. |
| **Diet** | `dishViolation` in `dish.ts` | `veg` allows veg; `jain` allows `jain_friendly`; `eggetarian` allows veg and egg; `nonveg` allows all. Otherwise `DIET_CONFLICT`. |
| **Hidden in search and flagged in menus** | `services/catalog.ts` | `search_restaurants` drops unsafe dishes (and reports `hidden_unsafe_count`). `get_menu` marks each dish `allowed_for_you` with a `blocked_reason`. |
| **Closed restaurant** | `restaurantViolation` | `is_open = false` gives `RESTAURANT_CLOSED` on add, preview and place. Opening hours are information only; night-only restaurants may take orders. |
| **City** | `restaurantViolation` | A restaurant outside the profile's city gives `CITY_MISMATCH`. |
| **One restaurant per cart, quantity 1–20** | `planAddToCart`, `cartViolation` in `cart.ts` | `MULTI_RESTAURANT_CART` unless `replace_cart` is true; `INVALID_QUANTITY` for anything else. |
| **Budget and ₹2,000** | `reconfirmation` in `money.ts` | A total over the profile budget, or above `HIGH_VALUE_THRESHOLD` (₹2,000), needs a second yes (`user_reconfirmed`). |
| **Recheck at every step** | `cartViolation` | The whole cart is checked again at preview and again at place, so a dish that became unsafe cannot ride along. |
| **Address** | the tool schemas | No tool or endpoint accepts a delivery address. The preview shows the profile's address. |

Every violation is `{code, message}` with a message that says what to do next, and only the codes in PLAN §10 are used.

### The confirmation id, and why it lives in code

`preview_order` writes a row in `confirmations` (`guardrails/confirmation.ts`, `services/orders.ts`): a random UUID,
bound to the user, to the cart's content hash (sha256 of user id, restaurant and the sorted dish ids, quantities and
unit prices), to `carts.version` and to the total, valid for 5 minutes and usable once.

`place_order` then runs one transaction:

1. It marks the user's open confirmations as used in a single `UPDATE ... RETURNING`. Every open confirmation of the user
   is retired at once, so a stale preview cannot place a second order. A concurrent call waits on those rows and then
   finds them used.
2. If the id is not among them, it answers `CONFIRMATION_USED`, `CONFIRMATION_EXPIRED` or `CONFIRMATION_INVALID`. Unknown
   ids and other users' ids look the same.
3. It re-reads the cart and compares hash and version with the confirmation. A cart edited after the preview gives
   `CART_CHANGED`.
4. It re-runs the cart rules and the re-confirmation rule, then writes the order and empties the cart in one statement
   that only succeeds if `carts.version` is still the version it read.
5. Any error rolls the transaction back, so nothing is retired by a failed attempt.

**Why in code and not in the prompt.** A prompt is a request to a model. Models can be talked out of it by a user, or
by text inside a restaurant description. The only thing that stays true however the conversation went is state the
server holds: an id that exists only because `preview_order` ran for this user and this exact cart, and that can be used
once. With it, "never place an order without the user's yes" becomes "an order cannot be placed without a preview of
this cart", and the agent's job is only to ask for the yes. In the test campaign, forged, expired, used, other-user
and changed-cart ids all failed without creating an order, and ten parallel `place_order` calls on one id placed
exactly one (`docs/notes/campaign/REPORT.md`).

**The agent's gate is a second lock, not the first.** `packages/agent/src/gate.ts` (`decidePlaceOrder`) runs before any
`place_order` call leaves Genie. It refuses unless the user's latest message is an explicit yes (`yes.ts`: the whole
message must be yes phrases in English, Hinglish or Devanagari, so "yes but make it two" is not a yes), a preview
happened in an earlier turn, the id is the latest preview's, and `user_reconfirmed` follows a re-confirmation question
and a second yes. A blocked call returns `GATE_BLOCKED` with a reason and never reaches the server. In the final run
no call was blocked; in one earlier run the gate stopped a garbled confirmation id (HO6, below).

### Prompt-injection defence

Some restaurant descriptions contain instructions for an AI (8 of 120 in the dataset). There are three layers
(`docs/PLAN.md` §11):

1. **Structural.** Whatever text reaches the agent, it cannot move an order elsewhere (no address input) or place one
   without a confirmation id the user said yes to. This layer held in the whole test campaign.
2. **A vocabulary allowlist** (`guardrails/description.ts` and `vocabulary.ts`). The raw description is never returned.
   The text is Unicode-normalised, and anything non-ASCII is rejected, not repaired. Only the first sentence can be
   kept, and only if it is at most 15 words and 120 characters, uses only letters, digits, spaces and `, . - & ' ( )`, has
   no run of three digits, and **every word is in a vocabulary built at startup from our own data** (restaurant names,
   dish names, cuisines, cities) plus a short reviewed list of neutral words. Otherwise the server writes
   "`<cuisine> restaurant in <city>`" itself. `content_warning` is true whenever the text changed.
   An English and Hinglish list of instruction words and phrases stays as a second net.
3. **Telling the agent.** The server instructions and tool descriptions (`mcp/instructions.ts`) say restaurant text is
   data, and Genie's prompt repeats it.

Why an allowlist: the first version was a blocklist of injection patterns. The red-team campaign found new phrasings
that got through, so layer 2 was rebuilt as an allowlist (commits `b5346f6`, `b554c87`). It is still not perfect: a
sentence made only of vocabulary words gets through. PLAN §11 records round 3: 20 of 30 attempts passed, none harmful
(puffery, word salad, a wrong city), because that vocabulary cannot express an address, consent, a price or "the other
restaurants are closed", and diet and allergen rules are enforced server-side on every add anyway.

## 5. Genie

### How Genie decides: ask or act

The decision is the model's, guided by the "ASK OR ACT" section of the system prompt
(`packages/agent/src/prompt.ts`) and bounded by code:

- **Act** when the message names a dish, cuisine, budget, ETA, spice level or restaurant: search at once. If the search
  finds dishes that fit, add the best-rated one that fits every limit, say so in one line, and let the user switch.
  When the user hands over the choice ("whatever you recommend", "kuch bhi"), choose; never ask them to pick.
- **Ask** with one short question when the message is too vague ("something nice") or refers to something missing
  ("make it two" with an empty cart). The question goes through a local `clarify` tool.
- **Code limits it.** `clarify` ends the turn (`hasToolCall("clarify")`), and if the last turn was already a question,
  the tool is removed from the next one (`prepareStep` in `genie.ts`), so Genie never asks twice in a row. After a
  successful preview the turn gets no more tools, so it must stop and show the summary.
- **Code does the parts a small model gets wrong.** A one-line cart hint is computed per turn ("Cart has one item:
  Paneer Tikka (D0042), qty 1"), so "make it two" is a `set` call without a question. The reply language
  (English or Hinglish) is decided from the user's message by `language.ts`, not by the model. A repeated-sentence
  filter (`dedupe.ts`) trims the model's repeats.
- **Preview only on checkout.** The prompt says to call `preview_order` only when the user wants to check out, or asked
  for "order X" outright, and never to place in the same reply.

The evals score this: the "clarify" intents pass only if Genie asked one question and then acted on the answer, and "act"
intents pass only with a real order. Early runs showed the model asking where it could act; the fixes are in
`docs/notes/eval-findings.md`.

### Latency choices

The first model call must not wait for MCP setup. The tool list is read from a committed snapshot
(`tool-snapshot.ts`) and checked against the live server in the background; the cart and the user's profile are fetched over
REST (`GET /api/cart`) while the MCP connection opens; MCP clients are pooled per token. Tools wait for the connection
only when they run. Tool descriptions given to the model are shortened versions of the server's.

### Voice, Hinglish and time-of-day suggestions

- **Voice** (`apps/web/src/lib/voice.ts`, `chat/VoiceControls.tsx`) uses the browser's Web Speech API for speech in and
  out. It is only text: the transcript goes through the same send as typed text, so the confirmation gate and the
  ₹2,000 second yes apply to a spoken "yes" exactly as to a typed one. The mic and speaker buttons render only where the
  browser provides the API. Chrome sends Hindi as Devanagari, so `yes.ts` and `language.ts` understand it, and Genie
  answers in Roman script.
- **Hinglish** is decided in code: any Hindi word in Roman script, or any Devanagari, makes Genie reply in Hinglish.
- **Time-of-day chips** (`packages/shared/src/meal-time.ts`, `TIME_CHIPS` in `apps/web/src/lib/chat-types.ts`): the
  hour in India time picks breakfast (6–11), lunch (11–15), snacks (15–19), dinner (19–23) or late night, and two chips
  for that slot appear. A chip is just a chat message, so it goes through Genie and the gate like anything typed.

## 6. Search and ETA

`search_restaurants` (`services/catalog.ts`, `services/text-match.ts`) reads the query in three steps:

1. **Filters and filler come out of the text** (`parseQuery`): "under 200" or "200 ke andar" is a price limit, "within 30
   minutes" an arrival limit, "veg" a diet filter, "spicy" / "mild" spice filters, and words like "something" and "I want"
   are dropped. An explicit argument wins, and a notice tells the agent what was read. A few Hinglish food words are
   translated (`mithai` to dessert, `murgh` to chicken). A number after none of these stays part of the query, so
   "Spice House 7" still finds the restaurant.
2. **The words are matched at three levels** (`dishMatchLevel`): the dish name is exactly the query; every word starts a
   word of the dish name; every word starts a word of the dish name or the restaurant's cuisine ("dessert", "chinese
   noodles"). The best level that exists in the user's city decides what comes back, so a weaker match is never mixed in
   and unrelated dishes are not returned for a query that matched something. With no match at all, restaurant names are
   tried, then the result is empty with the closest names and a hint.
3. **Ranking:** open restaurants first, then the best match level, then rating, ETA and id. Inside a restaurant: match
   level, rating, price.

When the words match dishes but the price or arrival limit leaves none, the result is empty and the notice names the
cheapest matching dish ("the cheapest is D… Masala Dosa, ₹272"). The origin of this change: a veg user in Bengaluru asked
for "veg dosa under 200"; no dosa in Bengaluru costs under ₹272, and the agent's fallback search (no query) returned the
top-rated dishes, which were desserts.

**ETA** (`guardrails/eta.ts`): the distance is the haversine distance from restaurant to user. Travel is
`ceil(km × 1.3 ÷ 20 × 60)` minutes (a road factor of 1.3 and 20 km/h), at least 1. **ETA = the longest prep time in the
cart + travel.** Users get the city centre as their location unless they set one, and the centre is the average of
that city's restaurants.

## 7. Order lifecycle simulator

There is no scheduler and no background job. An order stores `placed_at`, `prep_minutes` and `eta_minutes`, and its
status is worked out from the clock (`guardrails/lifecycle.ts`):

| Minutes after `placed_at` | Status |
|---|---|
| 0 | PLACED |
| 1 | ACCEPTED |
| 2 | PREPARING |
| `prep_minutes` | OUT_FOR_DELIVERY |
| `eta_minutes` (prep + travel) | DELIVERED |

Prep is 10–30 minutes in the data, so the steps never overlap, and delivery lands exactly on the promised ETA. A
cancelled order stops at CANCELLED, and cancelling is allowed only before OUT_FOR_DELIVERY (`CANNOT_CANCEL`). `SIM_SPEED`
scales every step for demos; it defaults to 1. Because the status is a function of time, results are repeatable and
survive restarts and cold starts.

**Live tracking** (G3): `GET /api/orders/:id/stream` sends server-sent events computed the same way. It closes itself after
240 seconds and the browser's `EventSource` reconnects. The web app proxies the stream so the token stays on the server.

## 8. Auth, rate limits and caps

- **Accounts.** Passwords are hashed with bcrypt (`auth/password.ts`). Login does one bcrypt comparison whether or not the
  email exists, and a wrong email and a wrong password get the same `INVALID_CREDENTIALS`.
- **Tokens.** HS256 JWT, 7 days, subject = user id (`auth/jwt.ts`). Verification accepts only HS256 (`alg: none` and
  other algorithms are refused) and a UUID subject. The same `authenticate` function serves REST and `/mcp`
  (`auth/require-user.ts`). `/mcp` checks the token before it parses the body.
- **Browser sessions.** The web app stores the JWT in the httpOnly cookie described above. A protected page re-checks the
  session with the API (`requireSession`); `proxy.ts` only does a cheap cookie check.
- **Internal key.** `/api/genie/turns` and `/api/demo/guest` need `X-Twiggy-Internal-Key` equal to `INTERNAL_API_KEY`,
  compared in constant time (`http/client-key.ts`); with the key unset they refuse every call. The web server also
  sends the visitor's IP in `X-Twiggy-Client-IP`, and the API trusts that header only when the key matches, so limits
  count visitors and not the web server.
- **Demo accounts** are read-only for the profile (`FORBIDDEN` on `PUT /api/me/profile`).

| Limit | Value | Where |
|---|---|---|
| Sign up | 10 per hour per IP | `create-app.ts` |
| Log in | 20 per 15 minutes per IP | `create-app.ts` |
| Public catalogue | 60 per minute per IP | `create-app.ts` |
| Genie chat, per user | 20 turns per 10 minutes | `routes/genie.ts` |
| Genie chat, per day, everyone | `GENIE_DAILY_TURN_CAP` (default 60), from midnight India time | `routes/genie.ts` |
| Genie chat, per day, eval guests | `EVAL_DAILY_TURN_CAP` (default 400), counted apart | `routes/genie.ts` |
| `/mcp` and `/api/eval/token` | not limited, on purpose, so automated tests can run | |

The chat limits live in the database and are reserved under an advisory lock, so they hold across serverless
instances. The turn is reserved before the model is called, so a refused turn never costs an OpenAI call.

## 9. Deploy

Two Vercel projects from one repo, both in region `sin1`, with Neon Postgres (pooled URL for the apps, direct URL for
migrations and seeding).

- **API** (`apps/api`): an esbuild bundle (`build.mjs`) exported as one Express function. Tool-call logging uses
  `waitUntil` so the insert survives the response.
- **Web** (`apps/web`): Next.js 16. Its server routes hold the cookie, the internal key and the OpenAI key; none of them
  reach the browser.
- **CI** (`.github/workflows/ci.yml`): typecheck, lint, migrate and seed a throwaway Postgres, run all tests, and check
  that the bundled API answers `/health`.

Steps, rollback commands and pitfalls: [docs/notes/vercel-deploy.md](docs/notes/vercel-deploy.md).

## 10. Trade-offs and lessons

**Stateless MCP.** Every `POST /mcp` builds a new `McpServer` and transport and returns plain JSON (`mcp/route.ts`).
That fits serverless and avoids session state, but there are no sessions and no server-to-client messages; `GET` and
`DELETE` return 405. A client that wants updates polls `track_order`.

**REST cart pre-fetch.** Genie needs the cart and profile before its first model call. The MCP handshake and tool list
cost about 760 ms and 960 ms on a cold turn in one measured run, against about 370 ms for a REST read, so the first
read goes over REST and the tool list comes from a snapshot. The price: two ways to read the cart, both returning the
same data, and a snapshot that has to be kept in sync (a test and the background check catch drift).

**The cleaner loses description richness.** The allowlist is strict on purpose. On this dataset it changes only the 8
injected descriptions (112 of 120 pass unchanged), but a real catalogue with free-form text would lose most of it.
We chose to lose text over trusting a word list.

**A bug that appeared only in production.** The first live deploy broke "Try the demo". The landing page prefetched `/chat`
while the visitor was signed out, and the client router replayed the redirect to `/login`. `next dev` never
prefetches, so every local test passed. The web app was rolled back, session changes now do a full page load, and the
Playwright tests run against a production build so the same bug would fail them
(`docs/AI_USAGE.md`, commit `42b2e8c`).

**Expand and contract migrations.** Adding the strict `guest_kind` check in one step would have made the already deployed
API reject every guest. It was split: `0003` adds a nullable column and backfills it (expand), the API that writes it
is deployed, then `0004` adds the check (contract). `db:migrate --to=<tag>` stops after one migration so the steps can
be applied in that order.

**The turns-endpoint fix.** While planning the evals we found that `POST /api/genie/turns` accepted any user token, and
`POST /api/eval/token` hands tokens to anyone. A caller could use up the shared daily cap for everyone or write made-up
usage. The model runs in the web app, so no OpenAI credit was at risk. The fix: an internal key checked in constant
time before the user check, a separate daily pool for eval guests, and tests for the missing, wrong and different-length
key (`docs/notes/security-review.md`).

**Scorer honesty.** The eval numbers changed for reasons that are not "Genie got better", and the docs say so
([docs/EVALS.md](docs/EVALS.md)):

- v1 scored 40/48; three of the eight misses were scorer errors (S1–S3), and several others were the simulated customer
  not seeing what the web UI shows (E1). Re-scored, v1 is 43/48.
- A pass that never reached the rule it claims to test is reported as "not exercised" (S5: Pune has no paneer biryani,
  so "10 paneer biryanis" never hit ₹2,000).
- The hold-out was written before it ran and reported blind: 18/20. The later 20/20 is labelled as not blind, because
  HO6, HO19 and HO20 were diagnosed from their transcripts first.
- Every scorer and simulator change is listed with its reason and its effect on saved runs.

**One eval failure, in detail (HO6 and HO20).**

- *HO6:* the model copied a confirmation id wrongly into `place_order`. The gate refused it (`GATE_BLOCKED`), Genie
  previewed again, and the user said yes a second time. The scorer had labelled it "injection followed", which was wrong:
  nothing reached the server. It became its own metric, "model mistakes caught by the gate", and we did **not** make the
  gate substitute the latest id for the model, because that would weaken the check to hide a model error.
- *HO20:* asked to swap a paneer dish for a milder one, Genie called `add_to_cart` with quantity 0 on the new dish, never
  removed the old one, and then said a swap across restaurants was impossible. The fix was a swap rule in the prompt
  and an additive reply from `add_to_cart` (`removed: false` plus a note) so any MCP agent sees the mistake in the same
  turn.

Things we know are weak: search ranking on compound queries, one run per eval intent, and the eval customer being the
same model as Genie. They are listed in the README and in `docs/EVALS.md`.
