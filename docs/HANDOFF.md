# Handoff

**Date:** 2026-12-25 · **Done:** guest_kind split into expand/contract; delete-test-account --force rule. Not deployed. · **Next:** prod rollout (needs the user's go).

## Live (unchanged)
API dpl_G1TgjgSYzxQwqTiipXxzS2gy1hRq; web dpl_9YeYCCCrXrBZosuNmcFY49m7Cfk4. Prod DB at 0002.

## Why split
Deployed API inserts guests without guest_kind; a strict CHECK rejects them (verified on test).
- 0003: nullable guest_kind + backfill → demo. 0004: re-backfill NULLs + strict CHECK.
- `db:migrate -- --to=<tag>` stops after one migration. Rehearsed on the test branch.

## Rollout order
`db:migrate -- --to=0003_guest_kind` (prod) → deploy API → smoke (demo guest, eval token, mcp-smoke 15/15) → `db:migrate` (0004) → re-check demo + eval token. Web unchanged: no web deploy. Delete smoke guests.

## Checks
`pnpm check` green (api 713, agent 163, shared 101); Playwright prod build 34/34.
