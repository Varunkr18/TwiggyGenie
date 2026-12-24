# Handoff

**Date:** 2026-12-25 · **Done:** M10b fixes, committed (68c2987), NOT deployed. · **Next:** deploy API + web (ask first), live check, then M11.

## M10b
- Hours: only is_open=false blocks; search notice + prompt; menu badge uses open_now.
- Repeated paragraph: model rewrote it in the next step; stream dedupe (packages/agent/src/dedupe.ts).
- Cards sorted by dishes named in text; Hinglish lines; "order kar do" is a yes.
- Prod test account livecheck-m10c-… deleted (scripts/delete-test-account.ts).

## Checks
`pnpm check` green (api 696, agent 143, shared 101); Playwright 32/32 (production build).
Sanity 15/15 (chat 10 needs API with LOCAL_FAKE_NOW=2026-12-24T18:15:00Z).

## Live (old)
Web dpl_GPYcziCGG9dLg6ZqKQxtHyfXi6oV; API dpl_563864euq24DbafiNKbYLKhzfoGg. Deploy notes: docs/notes/vercel-deploy.md.

## OpenAI spend
$0.0623 of $5 (M10b sanity $0.0301).
