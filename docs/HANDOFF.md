# Handoff

**Date:** 2026-12-25 · **Done:** search fix deployed (API + web), live-checked · **Next:** user runs eval v5, pastes results; then update README "v4 run" paragraph and EVALS "Limits" search line.

## Live
- API dpl_8ny3j7UTsHWD4eoG2gmkLHboAn3c (rollback dpl_96vnDeuc6D8WzAWk6KQ14sUzY6Qm).
- Web dpl_6pv7US3wnX4yFzBi7TcaKuzrn3AJ (rollback dpl_3XPPm2BeiG18Hbwz4CPrUDKLnfWF; `vercel rollback <id> --yes`, then `vercel inspect twiggy-genie-chat.vercel.app`).
- Checks: mcp-smoke 15/15; live queries OK ("veg dosa under 200" Bengaluru → cheapest ₹272 named, Mumbai → 5 dosas ≤₹200); Playwright 44/44 (first run failed on Neon timeouts, rerun green); live chat answered correctly, no console errors.
- Test guests deleted; 325 eval guests kept (need `--report`).

## Eval v5
- `pnpm eval --yes --max-cost=1.00 --out=evals/results-v5.json`, then `pnpm eval:summary --write`.

## Open
- Genie's no-query fallback can still list unrelated top-rated dishes.
- Demo password reuse outside the repo; Claude Desktop/Cursor configs untested.
