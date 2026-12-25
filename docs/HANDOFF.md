# Handoff

**Date:** 2026-12-25 · **Doing:** Bonus 1 voice (M12), built locally, pushed, NOT deployed · **Next:** user OKs web deploy, then tests the mic live; later the final eval run, guest cleanup.

## Live
- Web dpl_GHsXF6MwsXTuuRdfzHHYPSKqwt1T (no voice yet); rollback twiggy-dcunldy85-varnu.vercel.app.
- API dpl_96vnDeuc6D8WzAWk6KQ14sUzY6Qm (EVAL_DAILY_TURN_CAP=2000); rollback dpl_CkzgihbQ848d3VtSjTLTMLZbjtsE. Voice needs no API change.

## Voice
- `apps/web/src/lib/voice.ts` (hooks), `chat/VoiceControls.tsx`, `packages/shared/src/speech-text.ts` (cleaner). Voice = text through the same send, so the gate applies.
- `yes.ts` now accepts Devanagari yes (हाँ, ठीक है, कर दो) because hi-IN speech arrives in Devanagari. Whole-message match unchanged.
- Unsupported browser: mic disabled + tooltip. Speaker off by default (localStorage).
- Tests: shared 10, yes cases, `e2e/voice.spec.ts` (10, mocked speech, 390 px). `pnpm check` and 44 e2e pass.

## Evals
- `pnpm eval:summary [--write]` updates EVALS.md/README tables. Final row = placeholder: `pnpm eval --yes --max-cost=1.00 --out=evals/results-v4.json`.

## Open
- Search ranking ("veg dosa under 200" returned desserts).
