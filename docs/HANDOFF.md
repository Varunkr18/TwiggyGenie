# Handoff

**Date:** 2026-12-24 · **Done:** M6.5 (API live on Vercel) · **Next action:** M7 real clients against the live URL

## Verified state
- Live API: https://twiggy-api.vercel.app (sin1, public). Live checks: eval token, Inspector 8 tools,
  mcp-smoke 15/15, tool latency 0.12–0.37 s. tool_calls are written via waitUntil.
- API tests 639 pass. Eval-user cleanup on main: 1 deleted.

## Redeploy
`vercel deploy --prod` from the repo root, and only with the user's explicit go. Git isn't connected yet
(the Vercel GitHub App lacks repo access). Details: docs/notes/vercel-deploy.md.

## Don't change near the deadline
apps/api/vercel.json (buildCommand/outputDirectory/region), build.mjs, .vercelignore, project settings,
the `export default app` in src/index.ts.

## Open
WEB_ORIGIN and SIM_SPEED are unset in Production (the defaults apply). The preview bypass secret is still on
the project.
