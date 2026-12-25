# AI usage log

How AI was used to build Twiggy Genie, what it generated, what the developer decided, and how each output was
checked. Sources: `git log`, `docs/PLAN.md`, `docs/HANDOFF.md` and `docs/notes/campaign/REPORT.md`.

## Tools

| Tool                         | Used for                                                                                                                                                       |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Claude Code with Claude Opus 5.5 and Sonnet 5.5 | Writing the code, tests, scripts and docs, one milestone per session (PLAN §15). Commit trailers show 50 commits co-authored by Opus 5.5 and 19 by Sonnet 5.5 (as of 2026-12-25) |
| `project-memory` skill       | Resuming each session from `docs/HANDOFF.md` and writing a handoff of 150 words or fewer at the end                                                            |
| context7 MCP                 | Checking current docs before using a library (MCP SDK, Drizzle, Express, Next.js, AI SDK, Vercel), since our versions are newer than the model's training data |
| Astryx MCP and CLI           | The only UI component library in `apps/web`: component props, page templates, theme setup                                                                      |
| Hallmark skill               | The look of the landing and login pages, and its `sloplint` check                                                                                              |
| unslop skill                 | Plain-English pass on README, ARCHITECTURE and EVALS only, when the developer asks for it                                                                      |
| Parallel test agents         | The M6 test campaign: five agents (safety, injection, orders, search/ETA, protocol) ran against a local API on the test database at the same time              |
| Playwright MCP               | Opening the web pages after UI changes to check layout on desktop and mobile                                                                                   |

## What AI generated and what the developer decided

AI generated almost all of the code, tests, scripts and first drafts of the docs. It worked from a plan the
developer wrote and approved, and it stopped after every milestone for review.

The developer set the direction and made these calls (each one is now a rule in `AGENTS.md` or `docs/PLAN.md`):

- **Stack and hosting:** TypeScript monorepo, Express + the official MCP SDK, Postgres on Neon with Drizzle,
  Next.js + Astryx. Everything on Vercel (no Railway). No LangChain, Redis, queues, microservices or Python.
- **No deploy before tests:** the API went live only after the M6 attack tests passed (M6.5). Each production
  deploy needs an explicit go.
- **Safety lives in code:** all rules sit in one guardrail module used by REST and MCP, never only in a prompt.
  Orders take no delivery address; the address comes only from the profile.
- **Budget re-confirmation:** above the profile budget or above ₹2000, `place_order` refuses until the user says
  yes a second time (`user_reconfirmed=true`).
- **"nuts" means both** peanut and tree nuts.
- **Partial profile updates:** `PUT /api/me/profile` changes only the fields sent.
- **Vocabulary allowlist** for restaurant descriptions (M6b), after the campaign showed that a pattern blocklist
  let new injection phrasings through.
- **Night-only restaurants are allowed;** only `is_open=false` blocks an order.
- **Exact contract:** dataset ids (R001, D0001), tool names, the eval-token endpoint and the error codes stay
  exactly as in PLAN §8–§10.
- **The developer runs long LLM loops:** AI never runs the full eval script; it gives the command.
- **Genie model and budget (M9):** OpenAI directly with gpt-6-luna (the cheapest), swappable by env. A $5 credit
  must last to 31 January, so: 60 Genie turns per day in total, 20 messages per 10 minutes per user, mock model
  only in CI and Playwright, and every real-model run prints its estimated cost first.
- **Web auth (M8):** the browser never holds the API token (BFF pattern with an httpOnly cookie). "Try the demo"
  creates a fresh guest per click so visitors never share a cart, and the web server forwards the visitor's IP
  with a shared key so rate limits count each visitor.

## How AI output was verified

- **Automated tests on every milestone.** `pnpm check` (typecheck, lint, tests) runs before every commit, and CI
  runs it on every push against a throwaway Postgres. At M8 there are 649 API tests, 86 shared and 2 agent tests.
- **The M6 test campaign (find, don't fix).** Answer keys were computed from `data/*.json` and PLAN §7 without
  importing app code. About 5,040,000 in-process safety checks (4 diets × 14 allergen sets × 6 cities × 3000
  dishes × 5 checks) plus about 109,000 checks over MCP found no unsafe dish allowed, added or returned. Order
  consent held against forged, expired, used, other-user and changed-cart confirmation ids and 10-way races.
- **Red-team rounds on prompt injection.** The campaign's injection agent tried 50 new phrasings and found the
  first description cleaner too weak (one critical finding, R007/R077). M6a and M6b fixed it, and the rounds were
  re-run before and after (`docs/notes/campaign/B-phrasings-*.json`).
- **Manual checks against the live API.** MCP Inspector (web UI and CLI) listed the 8 tools on the live `/mcp`.
  `scripts/mcp-smoke.ts` passed 15 of 15 checks live, and tool latency was measured (0.12–0.37 s).
- **UI checks (M8).** A Playwright smoke test (landing → login → chat → profile → logout, plus two demo guests with
  separate carts) and screenshots at 1280 px and 390 px through the Playwright MCP.

## Milestone log

One short entry per milestone, from M8 on.

- **M8 (2026-12-24), Genie web foundation.** AI generated: Astryx setup, BFF session routes, the landing, login,
  signup, profile and chat-layout pages, the demo-account seed, the rate-limit key behind the BFF, the Playwright
  smoke test. Developer decided: fresh guest per demo click, forwarding the visitor IP with an internal key, demo
  password only from env. Verified: `pnpm check`, Playwright smoke 3/3 on the local API (test DB), screenshots at
  two widths. The smoke run caught a bug the AI had written: the demo-seed unit test deleted the real demo accounts
  on the test database. It was fixed before the commit.
- **M9 part 1 (2026-12-24), Genie agent, confirmation gate and latency pass.** AI generated: the agent package
  (MCP client, clarify tool, confirmation gate as a pure state machine, scripted mock model, per-turn cost and
  timings), the API chat limits (`/api/genie/turns`), read-only demo profiles (FORBIDDEN), the `.ts` import fix for
  Turbopack, and `scripts/genie-sanity.ts`. Developer decided: gpt-6-luna and the budget limits, demo accounts may
  chat, the latency targets and fixes (cached tool list, pooled clients, short tool descriptions, parallel tools,
  lowest reasoning effort). Verified: `pnpm check` (agent 106, API 661, shared 86); 6 scripted chats with the real
  model against the local API on the test database, 6/6 after one prompt and one gate fix. The real-model runs
  caught two AI mistakes: the gate refused a valid second yes when Genie asked the re-confirmation in words, and a
  sanity check missed "couldn’t" with a curly apostrophe. OpenAI spend so far: $0.0194.
- **M9 part 2 + 3 (2026-12-24), /chat UI and tests.** AI generated: `/api/chat` (UI message stream, turn
  reservation in parallel with Genie's setup, usage recorded after the response), `/api/cart`, the chat page with
  Astryx Chat components (streamed text, tool cards with spinners, preview card with "Yes, place it" / "No", live
  cart panel, friendly limit/resting banners, browser time-to-first-word), the GENIE_MOCK script model, the
  Playwright chat flow, and `scripts/genie-chat.ts`. Developer decided: the UI scope and GENIE_MOCK for Playwright
  and CI. Verified: `pnpm check` (agent 113, API 661, shared 86), Playwright 9/9 on the mock model, `astryx doctor`
  0 failures, a browser check with screenshots. The browser check caught a hidden composer and agent-facing cart
  warnings shown to people; both were fixed. No OpenAI calls in this part (spend still $0.0194).
- **M9 finish (2026-12-24), behaviour fixes, Genie's character and chat polish.** AI generated: a fixed per-turn
  cart hint ("Cart has one item: …") so "make it two" needs no question; preview only on checkout ("place the
  order", "that's all", "bas") or an explicit "order X"; short order ids (#3A3289); a short CHARACTER block and
  style examples in the system prompt (safety and gate rules unchanged); sanity chats 7-9; the redesigned /chat
  (Genie avatar and bubbles, greeting with four quick replies, dish cards with the veg/non-veg/egg mark, spice
  meter and Add buttons that send a chat message, a "How Genie did this" step trace with friendly labels, preview
  and order-placed cards, a cart bottom sheet on phones, timings and result codes only with ?debug=1); the matching
  mock script and Playwright tests. Developer decided: the behaviour, tone and UI scope, the PLAN §12 wording
  (preview still always before any order) and the 9-chat run. Verified: `pnpm check` (agent 127, API 661, shared
  86); 9/9 sanity chats with gpt-6-luna ($0.0064); Playwright on the mock model with screenshots at 1280 and 390;
  Hallmark sloplint 0 FAIL; `astryx doctor` 0 failures. The browser check caught a dish grid squeezed to one column
  and a square focus box on the composer; both were fixed. The egg mark uses the theme's orange because its yellow
  is under 3:1 contrast on white. OpenAI spend so far: $0.0258.
- **M10 (2026-12-24), live tracking, "your usual", time chips, history, deploy.** AI generated: the order SSE
  stream (`GET /api/orders/:id/stream`, status from timestamps, closes at 240 s), `/api/me`, `/api/me/usual`,
  `POST /api/demo/guest` (web server only) with seeded past orders that pass the guardrails, the web stream proxy,
  the Astryx Stepper tracker with an ETA countdown in the chat and cart panel, the usual chip, India-time meal chips,
  the greeting by name, per-tab chat history, the tests, and the Vercel setup for `twiggy-web`. Developer decided:
  the scope, a separate guest endpoint so `/api/eval/token` stays unchanged, real names for the demo accounts,
  moving the Hinglish check and Hallmark landing to M10b, and every production step ("env set"). Verified:
  `pnpm check` (shared 98, agent 128, API 677), Playwright 21/21 on the mock model, `astryx doctor` 0 failures,
  live mcp-smoke 15/15, and live checks in a fresh browser (demo, usual chip, one real order with the tracker moving
  to Accepted, allergy refusal, 390 px). The tests caught two AI mistakes: history was saved only after a turn
  settled (a reload mid-reply lost it), and logout's page-exit save wrote the history back; both were fixed. The live
  check found `twiggy-web.vercel.app` already taken, so production uses twiggy-genie-chat.vercel.app. OpenAI spend
  so far: $0.0273.
- **M10c (2026-12-24), warm UI redesign and deploy.** AI generated: the twiggy-warm Astryx theme, the app shell
  (side nav, phone bottom nav, cart sheet), the landing page and original mascot SVG, photo dish cards, the cart
  rail with steppers and safety checks, /restaurants, the menu page, /orders, the public restaurant endpoint
  `GET /api/public/restaurants` (no descriptions) with tests, the WebP image script and dish mapping, and the
  tests. Developer decided: the design and reference image, the honesty rules (no fees, no review counts, real data
  only), the photos (AI-generated by the author), deploying in parts, and the rule that every session change is a
  full page load. Verified: `pnpm check` (shared 98, agent 128, API 695), Playwright 32/32 on the mock model against
  a production build (now the default e2e mode), `astryx doctor` 0 failures, sloplint 0 FAIL, live mcp-smoke 15/15,
  and live checks at 1440 and 390 px (demo, sign up, log in/out, one real order, allergy refusal, restaurants, a
  menu, orders). The first live deploy broke "Try the demo": the landing page prefetched /chat while signed out and
  the client router replayed the redirect to /login. Local tests ran on next dev, which never prefetches, so they
  passed; the web app was rolled back, fixed, covered by a production-build test that fails on the old code, and
  redeployed. Late at night Genie declined restaurants past their hours, so the real order came from a Mumbai night
  kitchen. OpenAI spend so far: $0.0322 (live check $0.0049, 7 turns).
- **M10b to M13 (2026-12-25), Hinglish and hours fixes, evals, voice, docs.** AI generated: the eval runner and
  simulated customer (`scripts/eval/`), the structural scorer and report, the Genie fixes the evals pointed to
  (language by code, act on named dishes, de-duplication, tool-list snapshot, the swap rule, Devanagari replies), voice
  ordering in the web app, the generated eval tables (`pnpm eval:summary`), and README, ARCHITECTURE and the walkthrough
  notes. Developer decided: the scope of each step, writing the hold-out before running it, reporting the blind
  18/20 as it was, running every eval themselves (AI gave the command and never ran the full script), the final
  v5 run, strict scoring of the ₹2,000 intents (S8, after the v5 audit), and that the demo password is public. Verified:
  `pnpm check` (shared 111, agent 227, eval 87, API 760), Playwright 44 (three runs in a row), and eval results saved in `evals/`. The evals caught AI mistakes in Genie and in the
  scorer: eight scorer changes (S1–S8) and five simulator changes (E0–E4) are listed in `docs/EVALS.md`. The
  docs were checked against the code and the dataset (for example the 112 of 120 descriptions that the cleaner keeps
  unchanged was counted with a script), and a secret scan of the tree and history was run. OpenAI spend: see the
  cost columns in `docs/EVALS.md`; the developer's own test calls are not included.
