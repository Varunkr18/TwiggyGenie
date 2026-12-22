# Handoff

**Date:** 2026-12-22 · **Milestone done:** M0 setup + docs update · **Next action:** M1 schema + dataset import (plan awaiting OK)

## Verified state
- pnpm monorepo: apps/api (Express, GET /health), apps/web (Next 16), packages/shared, packages/agent.
- Rules: AGENTS.md. Plan: docs/PLAN.md. Brief: docs/brief.md. Data: data/.
- `pnpm check` passes (5 tests). CI: .github/workflows/ci.yml.

## Decisions
- Order: M1 → M2 → M3 → M5 → M6 → M6.5 deploy API → M7 → Genie (M8+). Local only until M6.5.
- Hosting: Vercel only (no Railway), region sin1, Neon pooled string (PLAN §4 "Deployment").
- Over budget or above ₹2000 → place_order needs `user_reconfirmed` (PLAN §7, §9, §10).
- .claude/settings.json denies reading .env/.env.local. TypeScript 6.0. MCP client: `@ai-sdk/mcp`.

## Open issues
- Before M5: confirm MCP SDK 1.32 supports zod 4.
- At M6.5: Express entry-file rename; raw-.ts @twiggy/shared on Vercel.
- 430 dishes have spice_level 0 (data/README says 1–5).
