# Handoff

**Date:** 2026-12-25 · **Done:** live console check, guest_kind, eval cost rule (not deployed). · **Next:** prod migration (ask first), then M11 evals.

## Live (unchanged)
- API dpl_G1TgjgSYzxQwqTiipXxzS2gy1hRq; web dpl_9YeYCCCrXrBZosuNmcFY49m7Cfk4.
- Live check: home, demo → chat, /restaurants, R001, /orders, signed-out pages: 0 console errors, no failed requests. Demo guest deleted.

## This change
- users.guest_kind ('eval' | 'demo', CHECK matches is_eval_user); migration 0003 backfills existing guests → demo. Applied on the TEST branch only.
- cleanup-eval-users keeps eval guests with genie_turns until `--report=evals/results-vN.json` (generated_at, totals.turns/cost_usd, user_ids) covers them (apps/api/src/db/eval-cleanup.ts). PLAN §6, §13.
- e2e/console.spec.ts: fails on errors from our origins only.

## Before deploy
Run `pnpm --filter @twiggy/api db:migrate` on prod BEFORE deploying the API (new code writes guest_kind).

## Checks
`pnpm check` green (api 710, agent 163, shared 101); Playwright prod build 34/34.
