# Handoff

**Date:** 2026-12-25 · **Done:** DB-drop robustness fix committed and pushed (9fe5e79), NOT deployed · **Next:** user OKs API deploy → deploy, mcp-smoke 15/15, one live chat → user runs eval v5 (final) → code freeze, docs only; then update README "v4 run" paragraph and EVALS "Limits" search line.

## Fix
- Per-client error listener (pg-pool drops its own while a client is checked out); isConnectionError → HTTP 503 INTERNAL_ERROR "try again" (REST + MCP); narrow unhandledRejection handler. Test: apps/api/src/db/connection-drop.test.ts.

## Live (unchanged)
- API dpl_8ny3j7UTsHWD4eoG2gmkLHboAn3c (rollback dpl_96vnDeuc6D8WzAWk6KQ14sUzY6Qm).
- Web dpl_6pv7US3wnX4yFzBi7TcaKuzrn3AJ (rollback dpl_3XPPm2BeiG18Hbwz4CPrUDKLnfWF).

## Eval v5
- `pnpm eval --yes --max-cost=1.00 --out=evals/results-v5.json`, then `pnpm eval:summary --write`.

## Open
- Playwright: 43/44 twice (different single failure). m10 "live tracker" is flaky on the baseline too (2/3 fail; "place the order" sent while the Add turn streams). Not fixed.
- Genie's no-query fallback can list unrelated dishes. Demo password reuse; Claude Desktop/Cursor configs untested.
