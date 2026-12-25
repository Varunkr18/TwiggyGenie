# Handoff

**Date:** 2026-12-25 · **Doing:** M11 evals · **Next:** user runs the hold-out (`pnpm eval --yes --max-cost=1.00 --intents=holdout --out=evals/results-holdout.json`) and pastes the result. No Genie changes before that.

## Live
- Web dpl_GHsXF6MwsXTuuRdfzHHYPSKqwt1T (v2 Genie fixes); rollback twiggy-dcunldy85-varnu.vercel.app. Demo and chat checked.
- API dpl_5r3YV6PWLmigqQZvEWLkxQ7Bxj7h, EVAL_DAILY_TURN_CAP=1000 (400 used on 2026-12-25 before the run).

## Evals
- v2: 48/48, 0 violations, $0.111. v1 re-scored 43/48. Scorer S1–S5 and the audit: docs/notes/eval-findings.md.
- Hold-out: evals/holdout_intents.json (20); HO19/HO20 score the edit.
- Cleanup of eval guests needs --report per results file (v0, dry-run-2, v1, partial v2, v2, hold-out).

## Open
- 1 eval guest check: search ranking ("veg dosa under 200" returned desserts).
- Then docs/EVALS.md, README table.

## Checks
`pnpm check` green (api 723, agent 185, shared 101, eval 64).
