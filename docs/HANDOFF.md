# Handoff

**Date:** 2026-12-24 · **Done:** M9 (Genie agent and chat), committed. · **Next:** M10 per docs/PLAN.md §15.

## Verified state
- `pnpm check` green (agent 127, api 661, shared 86); Playwright 12/12 with GENIE_MOCK=1; sloplint 0 FAIL; `astryx doctor` 0 fails.
- 9/9 sanity chats on gpt-6-luna: "make it two" sets qty with one item, preview only on checkout, polite blocks.
- /chat: quick replies, dish cards with Add (sends a chat message), step trace, preview/placed cards, phone bottom sheet. Timings and codes only with `?debug=1`.

## Decisions
- PLAN §12: preview on checkout or "order X", still always before placing.
- Playwright uses `.next-e2e` (runs beside a dev server) and lifts the global 60/day turn cap (mock model, no cost).
- Migration 0002_genie_turns: test DB only. Main needs it before deploy.

## OpenAI spend (running total)
$0.0258 (M9 finish sanity $0.0064). Budget $5.
