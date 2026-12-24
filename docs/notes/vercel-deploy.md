# Vercel deploy: apps/api (M6.5)

Date: 2026-12-24. Source: Vercel docs (context7), @vercel/backends 39.0.0 dist/index.mjs, @vercel/functions 4.0.7, Vercel CLI 69.7.

## Project
- Project `twiggy-api`. Production URL https://twiggy-api.vercel.app. Functions run in sin1 (apps/api/vercel.json).
- Settings: Root Directory apps/api, framework express, install `pnpm install --frozen-lockfile`,
  "include source files outside the Root Directory" on, Fluid compute on, Standard Protection
  (previews protected, production public).
- The repo root is linked (`.vercel/`, gitignored). CLI deploys run from the repo root. `.vercelignore` at the root
  keeps `.env*` out of uploads: the CLI's default ignore list skips `.env.local` but not `.env`.
- Git connection: `vercel git connect` failed (the Vercel GitHub App probably has no access to the repo). Until
  it is connected, deploy production with `vercel deploy --prod`. Only deploy to production on the user's explicit go.
- Production env: DATABASE_URL (Neon main, pooled), JWT_SECRET. WEB_ORIGIN and SIM_SPEED are unset: the defaults
  (http://localhost:3000 and 1) are used.

## Build (why vercel.json sets buildCommand + outputDirectory)
- Zero-config Express runs the builder's own TypeScript check. That check compiles our ESM as CommonJS, so
  `helmet`'s default import was "not callable" (TS2349) and the build failed.
- The builder skips that check when a Build Command is configured. With `outputDirectory`, it takes the entry
  from that folder first. So vercel.json has `buildCommand: pnpm run build` (esbuild, build.mjs) and
  `outputDirectory: dist`. dist/index.js inlines @twiggy/shared and the vocabulary JSON. npm packages stay
  external and are traced. Types are checked by `pnpm typecheck` (CI).
- Local `vercel build` fails on Windows (EPERM symlink while installing the builder). Prove builds with a preview
  deploy (`vercel deploy --environment preview`). A plain `vercel deploy` on a project with no production
  deployment became production once.

## Runtime
- src/index.ts exports the app. It calls listen only without VERCEL. On Vercel, the env loader reads no .env.
- @vercel/functions: waitUntil is a no-op outside Vercel. attachDatabasePool acts only when VERCEL_URL and
  VERCEL_REGION are set, and it keeps the instance alive until idle clients time out, so the pool uses
  idleTimeoutMillis 5000 on Vercel.
- tool_calls: logAfterResponse calls waitUntil during the request and inserts on res finish/close. Verified
  live: 14 rows for the 14 smoke-test tool calls.

## Checks (2026-12-24, live)
GET / and /health 200. Eval token via curl and PowerShell. Inspector CLI tools/list: 8 tools.
mcp-smoke 15/15 PASS. Warm tool latency 119–369 ms (place_order 142–220 ms).

## M10 (2026-12-24): Genie web + redeploy steps
- Project `twiggy-web` (id prj_h7C6hFD18JvlIOrAukArEk3jCGlm): root apps/web, Next.js, sin1 (apps/web/vercel.json),
  Fluid on, Node 22.x, source outside root included, standard protection (previews protected, production public).
  `twiggy-web.vercel.app` belongs to someone else, so production is the added alias
  **https://twiggy-genie-chat.vercel.app** (Vercel also gives twiggy-web-kappa.vercel.app).
- Env (production): TWIGGY_API_URL, INTERNAL_API_KEY (secret), OPENAI_API_KEY (secret), GENIE_MODEL,
  GENIE_PRICE_IN_PER_M, GENIE_PRICE_OUT_PER_M. API added INTERNAL_API_KEY, GENIE_DAILY_TURN_CAP, WEB_ORIGIN.
- Deploy only committed code, from the repo root with a clean tree (`git status`):
  - API: `vercel deploy --prod` (the root `.vercel` link is twiggy-api). Then
    `pnpm exec tsx scripts/mcp-smoke.ts https://twiggy-api.vercel.app/mcp` → 15/15.
  - Web: `VERCEL_ORG_ID=team_Zm4gAHo0kYvrYyvWjUNqepqb VERCEL_PROJECT_ID=prj_h7C6hFD18JvlIOrAukArEk3jCGlm vercel deploy --prod`
    (does not touch the root link). Then open the site in a fresh context: Try the demo → usual chip.
- SSE: Fluid compute allows 300 s per function by default; the API stream closes at 240 s, the web proxy route has
  maxDuration 300, EventSource reconnects.
- Main DB: migrations 0000–0002 applied; db:seed-demo created the 3 demo accounts (Asha, Rohan, Imran) with 9 past
  delivered orders.

## M10c (2026-12-24): rollback and promote
- Roll back the web app: `vercel rollback <previous dpl id> --yes` with the twiggy-web VERCEL_ORG_ID/VERCEL_PROJECT_ID.
- After a rollback Vercel stops moving the production domain to new deployments: `vercel deploy --prod` builds but
  does not serve. Run `vercel promote <new deployment url> --yes`, then check with `vercel inspect twiggy-genie-chat.vercel.app`.
- `.vercelignore` keeps `data/images` (raw photos) and local `.next-*` builds out of uploads.

## guest_kind rollout (2026-12-25): expand/contract
- A strict CHECK breaks the API deployed before it. Order: `db:migrate -- --to=<expand tag>` → deploy API →
  `vercel inspect twiggy-api.vercel.app` shows the new id → smoke → `db:migrate` (contract).
- API dpl_26MUZRkzX8fnAkZtYw6iF4EV8QqW; the alias moved without a promote. Git push does not deploy.
