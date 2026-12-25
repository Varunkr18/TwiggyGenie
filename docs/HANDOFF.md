# Handoff

**Date:** 2026-12-25 · **Done:** search relevance fix (committed, NOT deployed) · **Next:** user OKs API deploy → `mcp-smoke` 15/15 + live queries → user runs eval v5.

## Search change
- `apps/api/src/services/text-match.ts` (`parseQuery`, `dishMatchLevel`) and `catalog.ts`: filters and filler read out of the query, levels exact dish / dish / cuisine, then restaurant names; empty-by-filter result names the cheapest match. Schema unchanged. PLAN §9, ARCHITECTURE §6 updated.
- Genie prompt: one line to offer that cheapest dish first (`prompt.ts`).
- Tests: api 755, shared 111, agent 227, eval 79.

## Eval v5
- `pnpm eval --yes --max-cost=1.00 --out=evals/results-v5.json`, then `pnpm eval:summary --write`. README shows v5 as pending until then; update README "v4 run" paragraph and EVALS "Limits" search line.

## Live
- Web dpl_3XPPm2BeiG18Hbwz4CPrUDKLnfWF; API dpl_96vnDeuc6D8WzAWk6KQ14sUzY6Qm (rollback dpl_CkzgihbQ848d3VtSjTLTMLZbjtsE). The web app needs no deploy for the prompt change to be measured by evals, but does for users.
