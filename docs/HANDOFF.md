# Handoff

**Date:** 2026-12-25 · **Done:** DB-drop fix deployed and live-checked; e2e chat race fixed · **Next:** user runs eval v5 (final). After v5: code freeze, docs only; update README "v4 run" paragraph and EVALS "Limits" search line.

## Live
- API dpl_E8FSk13852bEEXQkGjPoUC3sn8Ej (rollback dpl_8ny3j7UTsHWD4eoG2gmkLHboAn3c; `vercel rollback <id> --yes`, then `vercel inspect twiggy-api.vercel.app`).
- Web dpl_6pv7US3wnX4yFzBi7TcaKuzrn3AJ (rollback dpl_3XPPm2BeiG18Hbwz4CPrUDKLnfWF).
- Checks: mcp-smoke 15/15; live chat "veg dosa under 200" answered correctly, no console errors; pnpm check green; Playwright 44/44 three runs in a row.

## Fixes
- DB drop: per-client error listener, HTTP 503 INTERNAL_ERROR "try again" (REST + MCP), narrow unhandledRejection handler. Test: apps/api/src/db/connection-drop.test.ts.
- e2e: apps/web/e2e/chat.ts `say` waits for the Stop button to go before sending (the composer drops a message sent mid-turn).

## Eval v5
- `pnpm eval --yes --max-cost=1.00 --out=evals/results-v5.json`, then `pnpm eval:summary --write`.

## Open
- Genie's no-query fallback can list unrelated dishes. Demo password reuse; Claude Desktop/Cursor configs untested.
