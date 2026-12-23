# Handoff

**Date:** 2026-12-23 · **Done:** M6a safety fixes · **Next action:** M6b (rest of REPORT.md "Fix next"; decide on a vocabulary allowlist)

## Verified state
- `pnpm check` passes (shared 86, api 397, agent 2). Main and test DBs migrated (0001_cart_version).
- Description cleaner is an allowlist (guardrails/description.ts, PLAN §11). Campaign B: 97 → 0 failures; live flow 472/472.
- Consent: only JSON `true` counts for user_reconfirmed/replace_cart; confirmations are bound to cart version + hash; placing an order retires the user's other confirmations; confirmation_id is required.

## Decisions
- Word list is a second net. The fallback "<cuisine> restaurant in <city>" replaces anything else.

## Open issues
- Red team round 2: 48 plain-English bypasses (REPORT.md "M6a status"). Choose: vocabulary allowlist or accept.
- At M6.5: env.ts repoRoot needs pnpm-workspace.yaml; set `trust proxy` 1. Eval users accumulate.
