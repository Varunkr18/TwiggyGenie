# Handoff

**Date:** 2026-12-25 · **Doing:** M11 evals, v2 rerun · **Next:** with the user's go: EVAL_DAILY_TURN_CAP=1000 on prod + API redeploy + live checks; then user runs v2 (`pnpm eval --yes --max-cost=1.00 --out=evals/results-v2.json`).

## State
- Live: web dpl_8eXBjH921tjtdvQAhQ5cMepgnvV1, API dpl_4ak83xQ7U4va9TPnodcs9UUroJxS. Genie fixes below run in the eval locally; the web gets them only after a deploy (needs the user's go).
- v2 partial run (36/36, 0 violations; cap 400 stopped it before 37–40, H1–H8): evals/partial/. Tool-list warning was key order only; `sameTools` now ignores it.
- v1: 40/48 run, 43/48 re-scored (evals/rescored/), 0 violations, $0.12.
- v2 changes: scorer S1–S3, simulator E1–E3, Genie reply language by code, act-on-named-dish, no unprompted caveats, sentence dedupe, tool-list snapshot. Details: docs/notes/eval-findings.md.
- /api/genie/turns needs X-Twiggy-Internal-Key (docs/notes/security-review.md).

## Open
- 1 eval guest (curl check): cleanup-eval-users after 24 h.
- Search ranking: "veg dosa under 200" returned desserts.

## Checks
`pnpm check` green (api 722, agent 185, shared 101, eval 53).
