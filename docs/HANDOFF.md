# Handoff

**Date:** 2026-12-24 · **Done:** M10c warm UI redesign (local, committed, not deployed). · **Next:** user's go for deploy, then M10b/M11.

## State
- New pages: /restaurants, /restaurants/[id], /orders; profile in the app frame. Chat has a cart rail and safety checks.
- API: new `GET /api/public/restaurants?city=` (no descriptions). Local mcp-smoke 15/15.
- Photos: owner-supplied, look AI-generated; licence unconfirmed (apps/web/public/food/CREDITS.md).

## Deploy (needs explicit go)
API first (new endpoint), then web: docs/notes/vercel-deploy.md → "M10". Then live mcp-smoke 15/15.

## Checks
`pnpm check` green (shared 98, agent 128, api 695); Playwright 29/29 (mock); astryx doctor 0 fail; sloplint 0 FAIL on app/components/lib (generated theme CSS flags its own tokens).

## Rules
Deploy only committed code. README demo password is a placeholder.

## OpenAI spend
$0.0273 of $5 (no model calls in M10c).
