# Handoff

**Date:** 2026-12-25 · **Doing:** M11 evals · **Next:** user reviews docs/EVALS.md draft; then README v2/v3 table, cleanup of eval guests.

## Live
- Web dpl_GHsXF6MwsXTuuRdfzHHYPSKqwt1T; rollback twiggy-dcunldy85-varnu.vercel.app.
- API dpl_96vnDeuc6D8WzAWk6KQ14sUzY6Qm (add_to_cart removed/note; EVAL_DAILY_TURN_CAP=2000, hidden); rollback dpl_CkzgihbQ848d3VtSjTLTMLZbjtsE.

## Evals
- Nine runs re-scored with final rules (S1–S7), saved in evals/rescored/. v3 48/48, hold-out blind 18/20, after fix 20/20, 0 violations, 1 gate-blocked call.
- S6: not-found needs a real alternative from that turn's tool results. S7: gate-blocked calls are a metric, not a violation.
- Prompt example (search first, then R… id) is not measured yet; re-run only if the user asks.
- Cleanup of eval guests needs --report per results file (dry run first).

## Open
- Search ranking ("veg dosa under 200" returned desserts).

## Checks
`pnpm check` (api 725, agent 191, shared 101, eval 74).
