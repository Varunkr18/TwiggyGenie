# Handoff

**Date:** 2026-12-24 · **Done:** M10c redesign, live. · **Next:** M10b/M11 (see follow-ups).

## Live
- Web dpl_GPYcziCGG9dLg6ZqKQxtHyfXi6oV (twiggy-genie-chat.vercel.app); API dpl_563864euq24DbafiNKbYLKhzfoGg.
- Live checks passed at 1440/390: demo, sign up, log in/out, order #58CAE8, allergy refusal, restaurants, menu, orders. mcp-smoke 15/15.

## Follow-ups
- Menu "Open now" badge reads is_open; show open_now (Desi Cafe 55 said "Open now" at 23:46).
- Genie repeats its last paragraph once; Genie refuses after-hours restaurants that the server allows.

## Deploy
docs/notes/vercel-deploy.md → "M10". After a rollback, `vercel promote` the new deployment.

## Checks
`pnpm check` green (api 695); Playwright 32/32 on a production build (E2E_MODE=dev for next dev).

## OpenAI spend
$0.0322 of $5 (M10c live $0.0049).
