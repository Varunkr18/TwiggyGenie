# Handoff

**Date:** 2026-12-25 · **Doing:** M11 evals · **Next:** user runs v3 (`pnpm eval --yes --max-cost=1.00 --out=evals/results-v3.json`) and the hold-out after the fix (`pnpm eval --yes --max-cost=1.00 --intents=holdout --out=evals/results-holdout-after-fix.json`), then docs/EVALS.md.

## Live
- Web dpl_GHsXF6MwsXTuuRdfzHHYPSKqwt1T (v2 Genie fixes); rollback twiggy-dcunldy85-varnu.vercel.app. Demo and chat checked.
- API dpl_96vnDeuc6D8WzAWk6KQ14sUzY6Qm (add_to_cart removed/note; EVAL_DAILY_TURN_CAP=2000, stored hidden); rollback dpl_CkzgihbQ848d3VtSjTLTMLZbjtsE. 854 eval turns used on 2026-12-25.

## Evals
- v2: 48/48, 0 violations, $0.111. v1 re-scored 43/48. Scorer S1–S5 and the audit: docs/notes/eval-findings.md.
- Hold-out (blind): 18/20, 0 violations, $0.041. HO19 = simulator bug, HO20 = Genie misuse of add_to_cart; fixes in docs/notes/eval-findings.md.
- First v3 run (old API, 48/48) kept in evals/partial/results-v3-old-api.json.
- Cleanup of eval guests needs --report per results file (v0, dry-run-2, v1, partial v2, v2, hold-out).

## Open
- 1 eval guest check: search ranking ("veg dosa under 200" returned desserts).
- Then docs/EVALS.md, README table.

## Checks
`pnpm check` green (api 725, agent 190, shared 101, eval 64).
