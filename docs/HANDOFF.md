# Handoff

**Date:** 2026-12-24 · **Doing:** M9 Genie agent + chat. Part 0 + Part 1 committed (checkpoint).
· **Next:** Part 2 (/chat UI, streaming + tool cards). Latency pass done: 6/6 pass, warm first word ~1 s.

## Verified state
- `pnpm check` green (agent 106, api 661, shared 86); web e2e 3/3; Turbopack bundles @twiggy/shared and @twiggy/agent.
- Workspace packages import with explicit `.ts` paths (`allowImportingTsExtensions`).
- packages/agent: createGenie, gate, mock model, OpenAI-only. Cached tool list, pooled MCP clients, REST cart pre-fetch,
  reasoning none, parallel tools, per-turn timings. `scripts/genie-sanity.ts --yes [--warm]`.
- API: FORBIDDEN for demo profile PUT; /api/genie/turns (20 per 10 min per user, GENIE_DAILY_TURN_CAP 60).
- Migration 0002_genie_turns: test DB only. Main needs it before the next deploy.

## Blockers
None. Key fixed; model id gpt-6-luna confirmed via /v1/models.

## OpenAI spend (running total)
$0.0194 (M9: sanity $0.0103, latency pass $0.0091). Budget $5.
