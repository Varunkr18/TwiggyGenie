# Handoff

**Date:** 2026-12-25 · **Done:** final pre-submission checks · **State:** code freeze, docs and config only.

## Verified
- Dataset: data/ files are byte-identical (SHA-256) to the official zip. Prod DB matches the official JSON in every field; the 8 injected descriptions are stored raw. evals/ uses the 40 official intents unchanged.
- Live: /api/eval/token returns {token}; /mcp lists the 8 tools; place_order with no or a fake confirmation id fails; "Try the demo" opens /chat.
- Repo public, CI green, no secrets in tree or history, commits Dec 22–25.

## Changed
- .env.example: optional PORT, EVAL_API_URL, LOCAL_FAKE_NOW, dev/test-only vars in one comment; PUBLIC_API_URL removed (also from docs/PLAN.md).
- Prod cleanup: 375 old guests deleted, one run per results file. Left: 3 real accounts, 1 demo guest, 1 eval guest (no turns).

## Checks
- pnpm check green (shared 111, agent 227, eval 87, API 760).

## Open
- Genie's no-query fallback can list unrelated dishes. Demo password reuse; Claude Desktop/Cursor configs untested.
