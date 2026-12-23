# Handoff

**Date:** 2026-12-23 · **Milestone done:** M5 MCP server · **Next action:** M6 attack tests (PLAN §15)

## Verified state
- `pnpm check` passes (shared 86, api 200, agent 2); CI green incl. build + /health.
- /mcp code: apps/api/src/mcp (route, server, instructions, log); tests in mcp.test.ts use the real SDK client.
- Inspector CLI lists the 8 tools against the bundled server. User still to try all 8 in Inspector.

## Decisions
- Stateless Streamable HTTP; GET/DELETE 405; auth before body parse.
- Rule errors: isError text with {"code","message"}, no structuredContent (SDK client validates it).
- Wrong input types get the SDK's "Input validation error" text, not logged.
- user_context in search, menu and cart outputs. Search ranks dish-name matches first.
- Inspector v2 needs `--server-url` (README).

## Open issues
- At M6.5: env.ts repoRoot needs pnpm-workspace.yaml; set `trust proxy` 1.
- /api/eval/token is open, so eval users accumulate (Inspector checks added 2 to main); plan a cleanup.
