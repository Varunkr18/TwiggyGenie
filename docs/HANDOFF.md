# Handoff

**Date:** 2026-12-24 · **Done:** M7 (live /mcp in Inspector, README uses live URL), M8 (Genie web foundation)
· **Next:** M9 Genie chat

## Verified state
- Live API https://twiggy-api.vercel.app (sin1). Redeploy only with explicit go (docs/notes/vercel-deploy.md).
- apps/web: Astryx neutral theme, BFF auth (httpOnly cookie, /api/session/*), proxy guards /chat and /profile.
  "Try the demo" = fresh guest via /api/eval/token.
- API: INTERNAL_API_KEY + X-Twiggy-Client-IP for per-visitor rate limits. `db:seed-demo` (needs DEMO_PASSWORD).
- Checks: `pnpm check` green; `pnpm --filter @twiggy/web test:e2e` 3/3 (API on test DB, ports 4100/3100).

## Open
- Turbopack can't resolve `.js` imports in @twiggy/shared; web uses `@twiggy/shared/dataset`. M9 needs a fix.
- Demo accounts not yet seeded on main. Vercel needs INTERNAL_API_KEY (both projects).
- Astryx RadioList/TextInput hydration warning (caret-color), library-side.
