# Handoff

**Date:** 2026-12-23 · **Done:** M6b (vocabulary allowlist + campaign quality fixes) · **Next action:** M6.5 deploy API

## Verified state
- `pnpm check` passes (shared 86, agent 2, api 630). Campaign B–E + mcp-smoke re-run: 0 failures except the documented won't-fix L-D7 (REPORT.md "M6b status").
- Cleaner: every word must be in the dataset vocabulary + neutral words (guardrails/vocabulary.ts, PLAN §11). Round 3: 20/30 harmless word-salad lines pass (residual risk).
- p50 < 0.6 s for every tool except place_order (618 ms, kept transaction: documented miss).

## Decisions
- Campaign keys updated from PLAN §9 (marked M6a/M6b in scripts).

## Open issues (M6.5)
- tool_calls are written after the response: use `waitUntil` on Vercel (mcp/log.ts).
- Vocabulary is a bundled JSON import; check the Vercel bundle includes it.
- env.ts repoRoot needs pnpm-workspace.yaml; set `trust proxy` 1.
- Run `scripts/cleanup-eval-users.ts --dry-run` against main, then for real with `--confirm-prod`.
