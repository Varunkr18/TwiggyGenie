# Handoff

**Date:** 2026-12-23 · **Milestone done:** M3 services + guardrails + REST · **Next action:** M5 MCP server

## Verified state
- `pnpm check` passes (shared 86, api 183 tests); CI green incl. build + /health.
- Rules: apps/api/src/guardrails (pure). Services: apps/api/src/services (`createCommerce`, injectable
  clock). Schemas for M5: packages/shared/src/commerce.ts. REST: apps/api/src/routes/commerce.ts.
- Local run verified: eval token → search → add → preview → place → track.

## Decisions
- Lifecycle: OUT_FOR_DELIVERY at +prep, DELIVERED at +eta (PLAN §7).
- Search: dish name OR restaurant name; plurals stripped; spicy/mild → filters.
- place_order checks guardrails before the budget rule.

## Open issues
- Before M5: MCP SDK 1.32 + zod 4.
- At M6.5: env.ts repoRoot needs pnpm-workspace.yaml; set `trust proxy` 1.
- /api/eval/token is open, so eval users accumulate; plan a cleanup.
