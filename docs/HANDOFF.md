# Handoff

**Date:** 2026-12-25 · **Done:** final eval v5 saved, audited, docs updated · **State:** code freeze, docs only.

## v5 (evals/results-v5.json, report-v5.md)
- 48/48, 0 violations, first token p50/p95 683/2036 ms, turn 1589/3614 ms, 5.81 tool calls (v4 5.29), $0.13165.
- Audit (docs/EVALS.md "v5 audit"): 3, 5, H5 hit the 6-turn limit. 3 earned; 5 and H5 passed with no order over ₹2,000, so the double yes was not exercised (v4 did, twice). Not a quality regression; +10% calls, +9% turns, +13% cost. Cause unproven (customer is a model, one run each); a second v5 run (~$0.13) would tell.
- README and EVALS carry a "How to read these numbers" box (development set, blind hold-out 18/20, same-model customer).

## Live
- API dpl_E8FSk13852bEEXQkGjPoUC3sn8Ej (rollback dpl_8ny3j7UTsHWD4eoG2gmkLHboAn3c). Web dpl_6pv7US3wnX4yFzBi7TcaKuzrn3AJ.

## Open
- docs/AI_USAGE.md still says "final v4 run" and API 725 tests (now 760).
- Genie's no-query fallback can list unrelated dishes. Demo password reuse; Claude Desktop/Cursor configs untested.
