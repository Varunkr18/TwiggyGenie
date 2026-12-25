# Handoff

**Date:** 2026-12-25 · **Doing:** M11 evals · **Next:** user runs the hold-out (`pnpm eval --yes --max-cost=1.00 --intents=holdout --out=evals/results-holdout.json`) and pastes the result; no Genie changes before that. Then ask before the web deploy with the v2 Genie fixes.

## State
- Live: web dpl_8eXBjH921tjtdvQAhQ5cMepgnvV1, API dpl_4ak83xQ7U4va9TPnodcs9UUroJxS. Genie fixes below run in the eval locally; the web gets them only after a deploy (needs the user's go).
- v2: 48/48, 0 violations, $0.111 (evals/results-v2.json). Scorer S4–S5 re-scored v1 (43/48) and v2 (48/48): evals/rescored/. Partial run kept in evals/partial/.
- v1: 40/48 run, 43/48 re-scored (evals/rescored/), 0 violations, $0.12.
- v2 changes: scorer S1–S3, simulator E1–E3, Genie reply language by code, act-on-named-dish, no unprompted caveats, sentence dedupe, tool-list snapshot. Details: docs/notes/eval-findings.md.
- /api/genie/turns needs X-Twiggy-Internal-Key (docs/notes/security-review.md).

## Open
- 1 eval guest (curl check): cleanup-eval-users after 24 h.
- Search ranking: "veg dosa under 200" returned desserts.

## Checks
`pnpm check` green (api 723, agent 185, shared 101, eval 57).
