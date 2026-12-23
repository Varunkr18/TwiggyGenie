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
