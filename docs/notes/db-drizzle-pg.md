# DB stack notes (drizzle-orm 0.45.4, drizzle-kit 0.31.11, pg 8.23.1)

Checked 2026-12-22 against installed source in node_modules/.pnpm and official docs. Scope: apps/api/src/db.

- Channel binding: pg supports SCRAM-SHA-256-PLUS only via `enableChannelBinding: true`. The
  `channel_binding=require` URL param is ignored by pg (no error). Verified working on Neon pooled + direct.
- `sslmode=require` is treated as verify-full by pg 8 (with a warning); pg 9 will stop verifying.
  We rewrite it to `verify-full` (src/db/connection.ts). sslmode in the URL OVERRIDES an `ssl` option.
- Neon pooled = PgBouncer transaction mode: no session SET, advisory locks, LISTEN/NOTIFY. drizzle
  transactions are fine. Migrations and the seed use the direct host.
- drizzle: third pgTable arg returns an ARRAY; `numeric(..., { mode: "number" })` returns number;
  `getColumns()` from v1 docs does not exist in 0.45 (use `getTableColumns`); upsert uses
  `sql.raw('excluded."col"')`. drizzle-kit loads schema via bundled tsx (resolves .js → .ts, workspace pkgs OK).
- `migrate()` runs all pending migrations in one transaction and picks them by journal timestamp only.
- Pool: always listen for `error`; `pool.end()` twice rejects (guarded in createDb). On Vercel (M6.5) add
  `attachDatabasePool` (docs/PLAN.md section 4).
- Open: apps/api `build` (tsc to dist) no longer gives dist/index.js once src imports raw-.ts @twiggy/shared;
  decide the build at M6.5.
