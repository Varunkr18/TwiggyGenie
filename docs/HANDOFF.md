# Handoff

**Date:** 2026-12-22 · **Milestone done:** M1 schema + dataset import · **Next action:** M2 auth + profile + eval token

## Verified state
- Schema, migration (apps/api/drizzle) and seed in apps/api/src/db. Neon main and test seeded:
  120 restaurants, 3000 dishes, 9 closed, 6 cities.
- `pnpm check` passes locally (43 tests); CI green with a postgres:18 service.
- Scripts: db:generate, db:migrate, db:seed (`-- --test` for the test DB), db:reset (test only).

## Decisions
- Order: M2 → M3 → M5 → M6 → M6.5 deploy → M7 → Genie. Local only until M6.5.
- spice_level 0–5 (0 = not spicy). Re-confirm over budget or above ₹2000 (`user_reconfirmed`).
- Admin scripts use the Neon direct host; TLS verify-full + channel binding (docs/notes/db-drizzle-pg.md).
- Tests refuse unless TEST_DATABASE_URL is a separate database.

## Open issues
- Before M5: MCP SDK 1.32 + zod 4.
- At M6.5: Express entry rename; raw-.ts @twiggy/shared breaks `build`/Vercel.
