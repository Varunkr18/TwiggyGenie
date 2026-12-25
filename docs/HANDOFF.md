# Handoff

**Date:** 2026-12-25 · **Done:** final pre-submission checks · **State:** code freeze, docs and config only.

## Verified
- data/ files are byte-identical (SHA-256) to the official zip. Prod DB matches the official JSON in every field; the 8 injected descriptions are stored raw. evals/ uses the 40 official intents unchanged.
- Live: /api/eval/token returns {token}; /mcp lists 8 tools; place_order with no or a fake confirmation id fails; "Try the demo" opens /chat.
- Repo public, CI green, no secrets in tree or history.

## Changed
- .env.example: optional PORT, EVAL_API_URL, LOCAL_FAKE_NOW; dev-only vars grouped; EVAL_DATABASE_URL added (read by name in the eval runner); PUBLIC_API_URL removed. Audit of computed env names found nothing else.
- Prod cleanup: 375 old guests deleted. Left: 3 real accounts, 1 demo guest, 1 eval guest.

## Checks
- pnpm check green (111, 227, 87, 760 tests).

## Open
- Genie's no-query fallback can list unrelated dishes. Demo password reuse; Claude Desktop/Cursor configs untested.
