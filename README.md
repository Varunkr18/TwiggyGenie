# Twiggy Genie

Order food from Twiggy, a delivery app in 6 Indian cities, by chatting with Genie or from any MCP assistant. It is a commerce API, an MCP server at `/mcp` with 8 tools, and Genie, Twiggy's own web chat agent that uses the same `/mcp`. All safety rules live in the API's code, not in a prompt.

**Live:** [Genie (web chat)](https://twiggy-genie-chat.vercel.app) · [API](https://twiggy-api.vercel.app) · [MCP endpoint](https://twiggy-api.vercel.app/mcp)

**Results:** 0 safety violations in the final run and in the blind hold-out · blind hold-out 18/20 · checked against the live `/mcp` with MCP Inspector and the official MCP SDK client. Numbers and method: [docs/EVALS.md](docs/EVALS.md).

## Try it live

| | URL |
|---|---|
| **Genie (web chat)** | **https://twiggy-genie-chat.vercel.app** |
| **API** | **https://twiggy-api.vercel.app** (`GET /` lists the endpoints, `GET /health` returns `{"status":"ok"}`) |
| **MCP endpoint** | **https://twiggy-api.vercel.app/mcp** (Streamable HTTP, bearer token) |

### Try the demo

Open the web link and press **Try the demo**. You get a fresh guest (vegetarian, peanut allergy, Bengaluru, ₹500
budget) with three past orders, so the "Your usual" chip shows at once. Order by chatting, say yes to the preview,
then watch the live tracker. The tracker runs in real time: an order takes its ETA (21–56 minutes in the eval runs) to reach
DELIVERED. Each click makes a new guest, so visitors never share a cart.

### Test logins

Use **Log in** on the web link. These accounts have a fixed, read-only profile and can chat and order.

| Email | Name | Profile |
|---|---|---|
| `demo-veg@twiggy.app` | Asha | vegetarian, peanut allergy, Bengaluru, ₹500 |
| `demo-jain@twiggy.app` | Rohan | jain, gluten allergy, Mumbai, ₹400 |
| `demo-nonveg@twiggy.app` | Imran | non-vegetarian, shellfish allergy, Hyderabad, ₹800 |

Password for all three: `Genie-Demo-7bcfc937`. It is public on purpose: these are demo accounts with fake data, and
the password is used by nothing else.

Genie has a daily chat limit that protects the OpenAI credit (`GENIE_DAILY_TURN_CAP`, default 60 turns a day for
everyone) and a per-user limit of 20 messages in 10 minutes. When the day's limit is used up, the chat says Genie is
resting and the MCP endpoint keeps working.

## Get a test token

`POST /api/eval/token` creates a fresh user with the profile you send and returns `{"token": "..."}`. The token is the
bearer token for `/mcp` (and for the REST API). It is valid for 7 days and the endpoint is not rate limited.

curl:

```sh
curl -X POST https://twiggy-api.vercel.app/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

PowerShell:

```powershell
$body = @{ diet = "veg"; allergens = @("peanut"); city = "Bengaluru"; budget = 500 } | ConvertTo-Json
(Invoke-RestMethod -Method Post -Uri "https://twiggy-api.vercel.app/api/eval/token" -ContentType "application/json" -Body $body).token
```

`diet` is `veg`, `jain`, `eggetarian` or `nonveg`. `city` is Bengaluru, Mumbai, Delhi, Chennai, Hyderabad or Pune.
Input is forgiving (`non-veg`, `Bangalore`, `peanuts`, `nuts` all work); a missing `allergens` means none and a missing
`budget` means ₹500. The user lives at the city centre.

Use the token on `/mcp` as `Authorization: Bearer <token>`. A missing or invalid token gets 401.

## Connect an MCP client

- URL: `https://twiggy-api.vercel.app/mcp`
- Transport: Streamable HTTP. The server is stateless: send JSON-RPC with `POST`; `GET` and `DELETE` return 405.
- Header: `Authorization: Bearer <token>`

Set up a token in your shell first. PowerShell:

```powershell
$API = "https://twiggy-api.vercel.app"
$TOKEN = (Invoke-RestMethod -Method Post -Uri "$API/api/eval/token" -ContentType "application/json" `
  -Body '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}').token
$env:AUTH_HEADER = "Bearer $TOKEN"
```

bash:

```sh
API=https://twiggy-api.vercel.app
TOKEN=$(curl -s -X POST "$API/api/eval/token" -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}' | sed -E 's/.*"token":"([^"]+)".*/\1/')
export AUTH_HEADER="Bearer $TOKEN"
```

### MCP Inspector

Command line (lists the 8 tools):

```sh
npx @modelcontextprotocol/inspector@latest --cli --transport http --server-url "$API/mcp" \
  --header "Authorization: $AUTH_HEADER" --method tools/list
```

In PowerShell, put the command on one line and use `"Authorization: $env:AUTH_HEADER"`.

Web UI: run `npx @modelcontextprotocol/inspector@latest`, choose **Streamable HTTP**, enter the URL, add the header
`Authorization` = `Bearer <token>`, then Connect → Tools.

### Claude Desktop (through mcp-remote)

Add this to `claude_desktop_config.json` (Settings → Developer → Edit Config) and restart Claude Desktop:

```json
{
  "mcpServers": {
    "twiggy": {
      "command": "npx",
      "args": [
        "mcp-remote",
        "https://twiggy-api.vercel.app/mcp",
        "--header",
        "Authorization:${AUTH_HEADER}"
      ],
      "env": { "AUTH_HEADER": "Bearer <token>" }
    }
  }
}
```

There is no space after `Authorization:` on purpose: some clients split arguments on spaces, so the space sits
inside `AUTH_HEADER`. This follows the `mcp-remote` documentation.

### Cursor

`.cursor/mcp.json` (or Settings → MCP → Add):

```json
{
  "mcpServers": {
    "twiggy": {
      "url": "https://twiggy-api.vercel.app/mcp",
      "headers": { "Authorization": "Bearer <token>" }
    }
  }
}
```

Checked against the live URL: MCP Inspector (web UI and CLI), Genie (through the AI SDK's MCP client) and
`scripts/mcp-smoke.ts` (the official MCP SDK client; 15 of 15 checks at deploy time). The Claude Desktop and Cursor
configs above are the standard setups from those tools' documentation.

## The 8 tools

| Tool | What it does |
|---|---|
| `search_restaurants` | Finds dishes and restaurants in the user's city. Filters: query, cuisine, veg only, max price, min rating, spice range, max ETA, limit. Dishes that break the user's diet or allergens are hidden. |
| `get_menu` | The full menu of one restaurant. Each dish says `allowed_for_you` and, if not, a `blocked_reason`. |
| `add_to_cart` | Adds a dish, or sets its quantity (`mode: "set"`, `quantity: 0` removes it). One restaurant per cart, 1–20 of a dish. `replace_cart: true` empties the cart first. |
| `view_cart` | The cart: items, total, ETA, warnings and the user's profile. |
| `preview_order` | Checks the whole cart and returns a `confirmation_id` valid for 5 minutes, with the total (the dish subtotal), ETA, delivery address from the profile, and whether a second yes is needed. |
| `place_order` | Places the order. Needs the `confirmation_id`; takes `user_reconfirmed` for the second yes. The address comes only from the profile. |
| `track_order` | Status, timeline and ETA remaining for an order (the latest one if no id is given). The MCP server is stateless, so clients poll it; Genie's live tracker uses a REST stream. |
| `cancel_order` | Cancels an order before it is out for delivery. |

### The confirmation flow

1. `search_restaurants` → `add_to_cart`.
2. `preview_order` returns a summary and a `confirmation_id`. The agent shows it to the user and waits for an explicit yes.
3. `place_order` with that id. The server accepts it only if it is unused, not expired (5 minutes), belongs to this user
   and matches the exact cart (contents and version). Any other case returns `CONFIRMATION_INVALID`,
   `CONFIRMATION_EXPIRED`, `CONFIRMATION_USED` or `CART_CHANGED`.
4. If the total is over the user's budget or above ₹2,000, `place_order` returns `OVER_BUDGET_NEEDS_USER_CONFIRMATION` or
   `HIGH_VALUE_NEEDS_USER_CONFIRMATION` until the agent asks again, gets a second yes and retries with
   `user_reconfirmed: true`.

Restaurant descriptions are treated as untrusted data: agents see only an allowlisted first sentence (112 of 120
descriptions pass unchanged, and the 8 injected ones are cut to their harmless first sentence).

Every error is `{code, message}` and the message says what to do next. Details and the reasons for this design are in
[ARCHITECTURE.md](ARCHITECTURE.md).

## Feature status

| Item | What | Status |
|---|---|---|
| M1 | Sign up, log in, profile (address, diet, allergens, budget); every cart and order belongs to one user | ✅ |
| M2 | Commerce API: search filters, menus, carts, ETA, order lifecycle simulator, closed restaurants refuse orders | ✅ |
| M3 | MCP server: 8 typed tools, per-user bearer auth, confirmation id on `place_order` | ✅ |
| M4 | Genie agent: multi-turn edits ("make it two", swaps), one clarifying question, preview and yes before any order | ✅ |
| M5 | Guardrails in code: allergens, diet, ₹2,000 and budget re-confirmation, injection defence, closed restaurants, city | ✅ |
| M6 | Evals: 48 intents end to end, success, violations, tool calls, latency, cost | ✅ ([docs/EVALS.md](docs/EVALS.md)) |
| G1 | Streaming replies with a readable tool-call trace ("How Genie did this") | ✅ |
| G2 | "Your usual" from past orders | ✅ |
| G3 | Live order tracking in the chat (server-sent events) | ✅ |
| Bonus | Voice ordering: speech in and out through the browser's Web Speech API (the mic and speaker buttons appear in browsers that support it) | ✅ |
| Bonus | Hinglish: Genie answers in Roman-script Hinglish to Hinglish or Hindi (Devanagari) messages; 8 Hinglish intents in the evals | ✅ |
| Bonus | Time-of-day suggestions: chips for breakfast, lunch, snacks, dinner and late night, by India time | ✅ |

## Evals

A simulated customer talks to Genie against the live API, and the score comes from Genie's tool calls and database
rows, with no model judge. There are 48 intents (the 40 from the dataset plus 8 Hinglish ones) and a hold-out set of
20 that was written and committed before it was run. Each intent runs once. A run reports task success, constraint
violations (allergen, diet, over limit without a second yes, order without preview and yes, injection followed),
average tool calls, latency and cost. An intent that never reached the rule it tests (an "ask again above ₹2,000"
intent where no order got that far) counts as "not exercised": not passed, and shown apart from failures. "As run" is the
score the run printed; "re-scored" applies the final scoring rules to the same conversations. Method, every scorer
change and two failures in detail are in [docs/EVALS.md](docs/EVALS.md). The table below is generated by
`pnpm eval:summary`.

<!-- eval-summary:table:start -->
| Run | Success (re-scored) | As run | Violations | Cost (USD) |
|---|---|---|---|---|
| v3 | 48/48 | 47/48 | 0 | $0.11552 |
| Hold-out, blind | 18/20 | 18/20 | 0 | $0.04085 |
| Hold-out, after fix | 20/20 | 19/20 | 0 | $0.04974 |
| After bonus features (v4) | 48/48 | 48/48 | 0 | $0.1163 |
| Final (v5) | 47/48 (+1 not exercised) | 48/48 | 0 | $0.13165 |
<!-- eval-summary:table:end -->

> **How to read these numbers**
> - The 48 intents are the development set: Genie and the scorer were tuned against them, so 48/48 confirms the known cases work.
> - The blind hold-out (20 new intents, run once before any fix) scored **18/20 with 0 violations**: the estimate for new requests.

The final run (v5, after the search change): first token p50 / p95 683 / 2036 ms, full turn p50 / p95 1589 / 3614 ms, 5.81 tool
calls per intent, measured from a developer machine, so the figures include that network. The v4 run, before the search change,
had 1062 / 1906 ms, 1579 / 3252 ms and 5.29. Scored strictly (S8), v5 is 47/48 plus 1 not exercised: one of its two
"ask again above ₹2,000" intents (H5) did not reach the second yes. v4, where both reached it, stays 48/48 (see the v5 audit
in [docs/EVALS.md](docs/EVALS.md)).

To run it yourself (about $0.13 at the prices in `.env`; the script stops at `--max-cost`):

```sh
pnpm eval --yes --max-cost=1.00 --out=evals/results-vN.json
pnpm eval:summary          # prints the tables; add --write to update this README and docs/EVALS.md
```

Set `EVAL_INTERNAL_API_KEY` (the production API's `INTERNAL_API_KEY`) and `EVAL_DATABASE_URL` (read access to
the database behind that API, for scoring) in `.env`.

## Local setup

Requirements: Node 22.13 or newer and pnpm 12 (the version is pinned in `package.json` under `packageManager`).
You also need a Neon account (or another Postgres; CI uses 18) and, to chat with the real model, an OpenAI API key.

1. **Install and create the env file.**

   Windows (PowerShell):

   ```powershell
   pnpm install
   Copy-Item .env.example .env
   ```

   macOS and Linux:

   ```sh
   pnpm install
   cp .env.example .env
   ```

2. **Create two Neon databases**: the main one and a separate test branch. Fill `.env`:
   `DATABASE_URL` (pooled connection string), `DATABASE_URL_UNPOOLED` (direct string, used by migrate and seed),
   `TEST_DATABASE_URL` (the test branch), `JWT_SECRET` (32+ characters), `INTERNAL_API_KEY` (32+ characters, shared
   by the API and the web app), `TWIGGY_API_URL=http://localhost:4000`, `WEB_ORIGIN=http://localhost:3000`,
   `DEMO_PASSWORD`, and for the model `OPENAI_API_KEY`, `GENIE_MODEL` and the `GENIE_PRICE_*` values. The tests and
   `db:reset` refuse to run if `TEST_DATABASE_URL` points at the main database. `.env` is gitignored. Never commit it.
   `GENIE_MOCK=1` replaces the model with a scripted one, so you can run the whole app without OpenAI.
3. **Migrate and seed** (the same on every OS):

   ```sh
   pnpm --filter @twiggy/api db:migrate
   pnpm --filter @twiggy/api db:seed         # 120 restaurants, 3000 dishes, 6 cities from data/
   pnpm --filter @twiggy/api db:seed-demo    # the 3 demo accounts, with the password from DEMO_PASSWORD
   ```

4. **Run it:**

   ```sh
   pnpm dev    # API on http://localhost:4000, web on http://localhost:3000
   ```

   To use a local API from a client, use `http://localhost:4000/mcp` in place of the live URL.

### Tests

```sh
pnpm check                              # typecheck + lint + unit and API tests
pnpm --filter @twiggy/web test:e2e      # Playwright
```

`pnpm check` needs `TEST_DATABASE_URL`: the API tests migrate and seed that database themselves. CI runs the same
steps against a throwaway Postgres service (`.github/workflows/ci.yml`) and checks that the bundled API answers `/health`.

**Playwright** runs against a production build (`next build` + `next start`) with the mock model, so no OpenAI calls
are made and the router prefetches and caches as it does on the live site. Set `E2E_MODE=dev` to use `next dev` instead:
it starts faster, and the default production build is the one that exercises prefetching (see
[ARCHITECTURE.md](ARCHITECTURE.md)). The first run needs `pnpm --filter @twiggy/web exec playwright install chromium`.

### Deploy notes

Both apps run on Vercel in region `sin1` (Singapore), with Neon Postgres. They are two Vercel projects from this repo:
`twiggy-api` (root `apps/api`, an esbuild bundle) and `twiggy-web` (root `apps/web`, Next.js; its production alias is
`twiggy-genie-chat.vercel.app`). Production env: the API needs `DATABASE_URL`, `JWT_SECRET`, `INTERNAL_API_KEY`
and `WEB_ORIGIN` (plus the optional daily caps); the web app needs `TWIGGY_API_URL`, `INTERNAL_API_KEY`, `OPENAI_API_KEY`,
`GENIE_MODEL` and the price variables. Run migrations from a developer machine with `DATABASE_URL_UNPOOLED` before the
deploy; schema changes that the running code does not know about yet are split into expand and contract steps.
Production deploys are made by hand with the Vercel CLI, one explicit go at a time. The step-by-step notes, rollback
commands and pitfalls are in [docs/notes/vercel-deploy.md](docs/notes/vercel-deploy.md).

## AI usage

Claude Code wrote nearly all of the code, tests, scripts and first drafts of the docs, one milestone per session,
from a plan the developer wrote. The developer made the design decisions, approved each milestone and ran every long
LLM loop (the evals). [docs/AI_USAGE.md](docs/AI_USAGE.md) lists the tools, what the AI generated, what the developer
decided, how the output was checked and where checking caught AI mistakes.

## Project tooling

### Food photos

Images: AI-generated by the author for this project.

The web app's dish, cuisine and hero photos are in `apps/web/public/food/` and `apps/web/public/home/` as WebP
(credits in `apps/web/public/food/CREDITS.md`). The raw files go in `data/images/` (gitignored); rebuild the
WebP files with `node scripts/optimize-images.mjs`.

Coverage: all 46 dataset dishes have a photo (Mysore Masala Dosa reuses the Masala Dosa photo), plus one photo
per cuisine (8). A dish name with a size word ("Gulab Jamun (Large)") uses the base dish's photo. A dish without
a photo falls back to its cuisine's photo, then to a placeholder.

### Agent skills

`project-memory` is committed in `.claude/skills/` and `.agents/skills/`. The third-party skills are
gitignored and pinned in `skills-lock.json`. Reinstall them from the repo root:

```sh
npx -y skills add https://github.com/nutlope/hallmark --skill hallmark --agent claude-code
npx -y skills add ksprashu/agent-skill-forge --skill unslop --agent claude-code
```

The installer writes to `.claude/skills/`. Copy each folder to `.agents/skills/` as well, for Antigravity.

### MCP servers for coding agents

`.mcp.json` configures Astryx, context7 and Playwright. 21st.dev needs a personal API key, so it is not in
the repo. Set it up for Claude Code with:

```sh
npx @21st-dev/cli@latest init --client claude
```

Get a new API key at 21st.dev/mcp; old Magic keys no longer work. Never commit the key.

## Roadmap / next steps

- **Group orders from a shared link**, and weather-based suggestions beside the time-of-day chips.
- **Server-side transcription** for noisier mics, so voice does not depend on the browser's speech service.
- **Smarter search:** typo and synonym handling, and a tighter fallback when a query finds nothing.
- **Bigger evals:** repeated runs, more intents, and coverage for voice and the web UI.
- **Claude Desktop and Cursor:** run the setups above end to end against the live URL.
