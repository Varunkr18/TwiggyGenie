# Handoff

**Date:** 2026-12-25 · **Doing:** M11 evals, docs · **Next:** commit docs/EVALS.md (after user OK); tomorrow the final run after the bonus features; then guest cleanup.

## Live
- Web dpl_GHsXF6MwsXTuuRdfzHHYPSKqwt1T; rollback twiggy-dcunldy85-varnu.vercel.app.
- API dpl_96vnDeuc6D8WzAWk6KQ14sUzY6Qm (EVAL_DAILY_TURN_CAP=2000, hidden); rollback dpl_CkzgihbQ848d3VtSjTLTMLZbjtsE.

## Evals
- `pnpm eval:summary [--write]` prints/updates the tables in docs/EVALS.md and README.md from the results files. No hand-copied numbers.
- Re-scored with S1–S7: v3 48/48, hold-out blind 18/20, after fix 20/20, 0 violations. Older runs use the catalog for S6 (weaker evidence); stated in EVALS.md.
- Final row = placeholder: `pnpm eval --yes --max-cost=1.00 --out=evals/results-v4.json`, then `pnpm eval:summary --write`.
- Prompt example (search first, then R… id) is not measured yet.
- Guest cleanup: --report per results file, dry run first.

## Open
- Search ranking ("veg dosa under 200" returned desserts).

## Checks
`pnpm check` (eval tests 79).
