# Handoff

**Date:** 2026-12-22 · **Milestone done:** M2 auth + profile + eval token · **Next action:** M3 services + guardrails

## Verified state
- `pnpm check` passes (shared 86, api 71 tests); CI green incl. build + /health smoke step.
- api bundles with esbuild (apps/api/build.mjs → dist/index.js); `start` = plain node.
- Auth: apps/api/src/auth (`authenticate` is reused by /mcp in M5). Routes: apps/api/src/routes.
- Profile normalizer: packages/shared/src/profile.ts.

## Decisions
- New codes in PLAN §10: EMAIL_TAKEN, INVALID_CREDENTIALS, RATE_LIMITED, NOT_FOUND, INTERNAL_ERROR.
- "nuts" → peanut + tree_nut. PUT profile is partial; location change without lat/lng → city centre.
- Never log DrizzleQueryError messages (they contain params).

## Open issues
- Before M5: MCP SDK 1.32 + zod 4.
- At M6.5: env.ts repoRoot needs pnpm-workspace.yaml; set `trust proxy` 1.
- /api/eval/token is open, so eval users accumulate; plan a cleanup.
