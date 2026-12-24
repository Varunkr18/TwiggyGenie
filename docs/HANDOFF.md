# Handoff

**Date:** 2026-12-24 · **Done:** M10 (tracking, usual, time chips, history, deploy). · **Next:** M10b (Dec 25: Hinglish check, Hallmark landing), then M11.

## Live
- Web: https://twiggy-genie-chat.vercel.app · API: https://twiggy-api.vercel.app (/mcp).
- Live checks passed: demo + usual chip, one real order with live tracker (Accepted at +1 min), allergy refusal, 390 px, history after reload. mcp-smoke 15/15.

## Redeploy
docs/notes/vercel-deploy.md → "M10": API `vercel deploy --prod` from root; web with VERCEL_ORG_ID/VERCEL_PROJECT_ID. Committed, clean tree only.

## Rules
- Deploy only committed code. No risky pushes near the deadline: small fixes, `pnpm check` + Playwright first.
- README demo password is a placeholder until the developer fills it in.

## Checks
`pnpm check` green (shared 98, agent 128, api 677); Playwright 21/21 (mock).

## OpenAI spend
$0.0273 of $5 (M10 live checks $0.0015).
