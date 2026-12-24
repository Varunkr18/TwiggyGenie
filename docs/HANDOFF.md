# Handoff

**Date:** 2026-12-25 · **Done:** M10b, live. · **Next:** M11 evals.

## Live
- API dpl_G1TgjgSYzxQwqTiipXxzS2gy1hRq; web dpl_9YeYCCCrXrBZosuNmcFY49m7Cfk4 (twiggy-genie-chat.vercel.app).
- Live checks: health, mcp-smoke 15/15, hours notice at 02:42 IST, gray "Outside listed hours" badge, demo + Hinglish chat → "haan" → order #2A9CE9. Its demo guest deleted.

## M10b
- Only is_open=false blocks orders (search notice, prompt, badge). Stream drops repeated paragraphs. Cards follow text. Hinglish yes/no gate tests.
- LOCAL_FAKE_NOW: local only (apps/api/src/clock.ts, tested).
- scripts/delete-test-account.ts: --email (livecheck-…) or --order-id (demo guest).

## Checks
`pnpm check` green (api 704, agent 163, shared 101); Playwright 32/32; sanity 15/15.

## Open
Eval users from mcp-smoke: `cleanup-eval-users.ts --confirm-prod` after 24 h.

## OpenAI spend
~$0.064 of $5.
