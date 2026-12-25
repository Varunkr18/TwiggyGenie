# Handoff

**Date:** 2026-12-25 · **Doing:** M11 evals · **Next:** user runs v1 (`pnpm eval --yes --max-cost=1.00 --out=evals/results-v1.json`), then I group failures by cause.

## Live
- Web dpl_8eXBjH921tjtdvQAhQ5cMepgnvV1, rollback to dpl_9YeYCCCrXrBZosuNmcFY49m7Cfk4.
- API dpl_4ak83xQ7U4va9TPnodcs9UUroJxS (e9ccb14), rollback to dpl_26MUZRkzX8fnAkZtYw6iF4EV8QqW.
- /api/genie/turns needs X-Twiggy-Internal-Key. Eval guests have their own pool, EVAL_DAILY_TURN_CAP (default 400).
  See docs/notes/security-review.md.
- Live checks passed: 2 web chats, 401 without the key, eval token 200, mcp-smoke 15/15.

## Evals
- `pnpm eval` (scripts/eval) reads EVAL_INTERNAL_API_KEY and EVAL_DATABASE_URL from .env.
- Scores 40 data intents + H1–H8 from tool calls and read-only DB rows.
- v0 dry run 0/3 was a simulator bug (fixed, 9601bdf). Re-run 3/3, 0 violations, $0.0046. Genie issues for v1:
  docs/notes/eval-findings.md. Eval guests of v0 runs: cleanup needs --report for each results file.

## Open
- 1 eval guest without turns (curl check): cleanup-eval-users after 24 h.
- Live check: "veg dosa under 200" returned desserts. Check search ranking.

## Checks
`pnpm check` green (api 721, agent 163, shared 101, eval 37). Playwright 32/34, then m10 re-run 9/9.
