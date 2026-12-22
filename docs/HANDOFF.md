# Handoff

**Date:** 2026-12-22 · **Milestone done:** M0 setup · **Next action:** M1 schema + dataset import

## Verified state
- pnpm monorepo: apps/api (Express, GET /health), apps/web (Next 16, default page), packages/shared, packages/agent.
- Rules: AGENTS.md (CLAUDE.md imports it). Plan: docs/PLAN.md. Brief: docs/brief.md. Data: data/ (checked against PLAN §5).
- `pnpm check` (typecheck + lint + test) passes locally with 5 tests. CI: .github/workflows/ci.yml.
- Skills: project-memory committed; hallmark and unslop gitignored, reinstalled via README "Dev setup".

## Decisions
- TypeScript 6.0, because typescript-eslint doesn't support 7 yet.
- pnpm 12 build approvals live in `allowBuilds`.
- The MCP client comes from `@ai-sdk/mcp`.
- hairline removed.

## Open issues
- Before M5: confirm MCP SDK 1.32 supports zod 4.
- apps/web shows an eslint 10 peer warning from eslint-config-next plugins.
- Intent profiles have no budget, so the eval uses 500.
