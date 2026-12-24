# Handoff

**Date:** 2026-12-25 · **Done:** guest_kind rollout live (expand/contract). · **Next:** M11 evals.

## Live
- API dpl_26MUZRkzX8fnAkZtYw6iF4EV8QqW (9e76e79), alias verified with vercel inspect. Rollback target: dpl_G1TgjgSYzxQwqTiipXxzS2gy1hRq.
- Web dpl_9YeYCCCrXrBZosuNmcFY49m7Cfk4, unchanged (no web code change).
- Prod DB: 0000–0004. users.guest_kind eval|demo with strict CHECK; 28 old guests backfilled → demo.

## Smoke (prod)
After deploy: health 200, eval token 200 (kind eval), demo 201 (kind demo), mcp-smoke 15/15. After 0004: eval 200, demo 201. Smoke demo guests deleted.

## Open
2 eval guests (smoke) with no turns: `cleanup-eval-users.ts --confirm-prod` after 24 h.
Eval cost rule: cleanup needs `--report=evals/results-vN.json` for eval guests with genie_turns.

## Checks
`pnpm check` green (api 713, agent 163, shared 101); Playwright prod build 34/34.
