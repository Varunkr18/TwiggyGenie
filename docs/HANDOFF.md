# Handoff

**Date:** 2026-12-23 · **Done:** M5 + test campaign (find only) · **Next action:** M6, start with the "Fix next" list in docs/notes/campaign/REPORT.md

## Verified state
- `pnpm typecheck && pnpm test` pass (shared 86, api 200, agent 2). No app code changed by the campaign.
- Campaign: scripts/campaign/ (launcher on :4100 against TEST_DATABASE_URL, random JWT secret), reports in docs/notes/campaign/.
- Diet/allergen safety: 0 failures (1,008,000 in-process cases + about 109k MCP checks). Order consent, isolation, races: 0 failures.

## Top findings
- Critical: R007/R077 injection not flagged (K1). High: cleaner misses paraphrases and obfuscation (43/50 new phrasings).
- Medium: user_reconfirmed accepts "yes"; a stale preview can place a 2nd order; confirmation_id optional (K4).

## Open issues
- At M6.5: env.ts repoRoot needs pnpm-workspace.yaml; set `trust proxy` 1.
- Eval users accumulate (about 1,200 more in the TEST db); plan a cleanup.
