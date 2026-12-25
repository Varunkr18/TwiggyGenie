# Handoff

**Date:** 2026-12-25 · **Done:** Bonus 1 voice, live · **Next:** user tests the mic on the live site; final eval run after the bonus features; then eval-guest cleanup.

## Live
- Web dpl_3XPPm2BeiG18Hbwz4CPrUDKLnfWF (voice, Devanagari fixes); rollback dpl_GHsXF6MwsXTuuRdfzHHYPSKqwt1T (`vercel rollback <id> --yes`, then check `vercel inspect twiggy-genie-chat.vercel.app`).
- API dpl_96vnDeuc6D8WzAWk6KQ14sUzY6Qm (EVAL_DAILY_TURN_CAP=2000); rollback dpl_CkzgihbQ848d3VtSjTLTMLZbjtsE.
- Live check passed: demo, typed Devanagari chat → Roman Hinglish reply, voice buttons visible, no console errors. 32 demo guests deleted; 277 eval guests kept (need `--report`).

## Voice
- `lib/voice.ts`, `chat/VoiceControls.tsx`, `shared/speech-text.ts`. Voice = text through the same send and gate.
- `yes.ts` accepts Devanagari yes; negatives tested (नहीं, मत करो, रुको, "हाँ लेकिन दो कर दो"…). `language.ts`: Devanagari → Hinglish.
- Checks: `pnpm check` (shared 111, agent 227, eval 79, api 725), e2e 44.

## Evals
- Final row: `pnpm eval --yes --max-cost=1.00 --out=evals/results-v4.json`, then `pnpm eval:summary --write`.

## Open
- Search ranking ("veg dosa under 200" returned desserts).
