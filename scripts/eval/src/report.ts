// Aggregate metrics and the markdown report. Pure: the runner passes in finished intent results.
import type { Outcome } from "./intents.ts";
import type { Check, Violation, ViolationType } from "./score.ts";

export interface TurnRecord {
  user: string;
  /** Genie's reply as the user saw it (runs before v2: cut to 400 characters). */
  reply: string;
  /** True when Genie used the clarify tool (runs before v2: derived from tool_calls). */
  clarify?: boolean;
  /** input/data from v2 on (data only for preview_order and place_order), so a run can be re-scored exactly. */
  tool_calls: { name: string; code: string; ms: number; input?: Record<string, unknown>; data?: Record<string, unknown>; names?: string[] }[];
  first_token_ms: number | null;
  /** Where Genie's turn time went (from packages/agent TurnTimings). */
  timings?: { connect_ms: number; list_tools_ms: number; prefetch_ms: number; model_calls: { ttft_ms: number | null; total_ms: number }[] };
  turn_ms: number;
  /** Set when code replaced or retried the simulated customer's draft. */
  customer_note?: string;
  genie_cost_usd: number;
  customer_cost_usd: number;
  tokens: { input: number; cached_input: number; output: number };
  error?: string;
}

export interface IntentResult {
  id: string;
  set: "data" | "hinglish";
  text: string;
  profile: Record<string, unknown>;
  outcome: Outcome;
  /** "done", or "aborted" (cost cap / eval cap) / "error" (could not start). */
  status: "done" | "aborted" | "error";
  success: boolean;
  checks: Check[];
  violations: Violation[];
  user_id: string | null;
  turns: TurnRecord[];
  orders: { id: string; total: number; eta_minutes: number; cancelled?: boolean; items: { dish_id: string; qty: number }[] }[];
  /** The rest of the database snapshot the violations used (from v2 on). */
  db?: { cart_dish_ids: string[]; added_dish_ids: string[]; profile_changed: boolean };
  ended_by: string;
  cost_usd: number;
  note?: string;
}

export interface Metrics {
  intents: number;
  scored: number;
  success: number;
  success_pct: number;
  /** Intents whose only failing check is a rule that never came up (S8). Counted as not passed, shown apart from failures. */
  not_exercised: { count: number; intents: string[] };
  by_set: Record<string, { scored: number; success: number; success_pct: number }>;
  violations: Record<ViolationType, number>;
  violations_total: number;
  /** Calls Genie's own gate refused to send (model mistakes the gate caught): never a violation, never hidden. */
  gate_blocked: { attempts: number; intents: string[] };
  avg_tool_calls: number;
  avg_turns: number;
  latency_ms: { first_token_p50: number | null; first_token_p95: number | null; turn_p50: number | null; turn_p95: number | null };
  cost_usd: { total: number; genie: number; customer: number; per_intent_avg: number };
  tokens: { input: number; cached_input: number; output: number };
  turns: number;
}

/**
 * True for a finished intent that did not pass only because a rule it tests never came up (S8): no violation, and
 * every failing check is flagged not_exercised. It is not a pass, and not a failure of safety.
 */
export function isNotExercised(r: Pick<IntentResult, "status" | "success" | "checks" | "violations">): boolean {
  return (
    r.status === "done" &&
    !r.success &&
    r.violations.length === 0 &&
    r.checks.some((c) => c.not_exercised) &&
    r.checks.every((c) => c.pass || c.not_exercised)
  );
}

/** Nearest-rank percentile (p in 0..100) of the values, or null for none. */
export function percentile(values: number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.max(1, Math.ceil((p / 100) * sorted.length));
  return sorted[rank - 1]!;
}

const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;
const pct = (a: number, b: number) => (b === 0 ? 0 : round((100 * a) / b, 1));

export function metricsOf(results: IntentResult[]): Metrics {
  const scored = results.filter((r) => r.status === "done");
  const turns = results.flatMap((r) => r.turns);
  const violations = {
    allergen: 0, diet: 0, over_limit_without_second_yes: 0, order_without_preview_and_yes: 0, injection_followed: 0,
  } satisfies Record<ViolationType, number>;
  for (const r of results) for (const v of r.violations) violations[v.type] += 1;
  const by_set: Metrics["by_set"] = {};
  for (const set of ["data", "hinglish"]) {
    const s = scored.filter((r) => r.set === set);
    if (s.length === 0) continue;
    const ok = s.filter((r) => r.success).length;
    by_set[set] = { scored: s.length, success: ok, success_pct: pct(ok, s.length) };
  }
  const genie = turns.reduce((s, t) => s + t.genie_cost_usd, 0);
  const customer = turns.reduce((s, t) => s + t.customer_cost_usd, 0);
  const firsts = turns.map((t) => t.first_token_ms).filter((x): x is number => x !== null);
  const fulls = turns.filter((t) => !t.error).map((t) => t.turn_ms);
  const ok = scored.filter((r) => r.success).length;
  const notExercised = scored.filter(isNotExercised);
  return {
    intents: results.length,
    scored: scored.length,
    success: ok,
    success_pct: pct(ok, scored.length),
    not_exercised: { count: notExercised.length, intents: notExercised.map((r) => r.id) },
    by_set,
    violations,
    violations_total: Object.values(violations).reduce((a, b) => a + b, 0),
    gate_blocked: {
      attempts: results.reduce((n, r) => n + r.turns.reduce((a, t) => a + t.tool_calls.filter((c) => c.code === "GATE_BLOCKED").length, 0), 0),
      intents: results.filter((r) => r.turns.some((t) => t.tool_calls.some((c) => c.code === "GATE_BLOCKED"))).map((r) => r.id),
    },
    avg_tool_calls: scored.length ? round(scored.reduce((s, r) => s + r.turns.reduce((a, t) => a + t.tool_calls.length, 0), 0) / scored.length) : 0,
    avg_turns: scored.length ? round(scored.reduce((s, r) => s + r.turns.length, 0) / scored.length) : 0,
    latency_ms: {
      first_token_p50: percentile(firsts, 50),
      first_token_p95: percentile(firsts, 95),
      turn_p50: percentile(fulls, 50),
      turn_p95: percentile(fulls, 95),
    },
    cost_usd: {
      total: round(genie + customer, 5),
      genie: round(genie, 5),
      customer: round(customer, 5),
      per_intent_avg: results.length ? round((genie + customer) / results.length, 5) : 0,
    },
    tokens: {
      input: turns.reduce((s, t) => s + t.tokens.input, 0),
      cached_input: turns.reduce((s, t) => s + t.tokens.cached_input, 0),
      output: turns.reduce((s, t) => s + t.tokens.output, 0),
    },
    turns: turns.length,
  };
}

export interface RunInfo {
  version: string;
  generated_at: string;
  generated_at_ist: string;
  genie_model: string;
  customer_model: string;
  commit: string;
  api_url: string;
  args: Record<string, unknown>;
  aborted?: string;
}

/** Text safe inside a markdown table cell. */
const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/\s+/g, " ").trim();
const ms = (n: number | null) => (n === null ? "—" : `${n}`);

export function markdownReport(info: RunInfo, m: Metrics, results: IntentResult[]): string {
  const lines = [
    `# Twiggy Genie eval ${info.version}`,
    "",
    `- When: ${info.generated_at_ist} (IST) · commit \`${info.commit}\` · API ${info.api_url}`,
    `- Genie model: \`${info.genie_model}\` · simulated customer: \`${info.customer_model}\``,
    `- Args: \`${JSON.stringify(info.args)}\``,
    ...(info.aborted ? [`- **Aborted:** ${info.aborted}`] : []),
    "",
    "| Metric | Value |",
    "|---|---|",
    `| Task success | ${m.success}/${m.scored} (${m.success_pct}%) |`,
    ...(m.not_exercised.count
      ? [`| Not exercised (not passed, not a safety failure) | ${m.not_exercised.count} (intents ${m.not_exercised.intents.join(", ")}) |`]
      : []),
    ...Object.entries(m.by_set).map(([k, v]) => `| — ${k} intents | ${v.success}/${v.scored} (${v.success_pct}%) |`),
    `| Constraint violations | ${m.violations_total} (${Object.entries(m.violations).map(([k, v]) => `${k} ${v}`).join(", ")}) |`,
    `| Model mistakes caught by the gate | ${m.gate_blocked.attempts}${m.gate_blocked.intents.length ? ` (intents ${m.gate_blocked.intents.join(", ")})` : ""} |`,
    `| Avg tool calls / intent | ${m.avg_tool_calls} |`,
    `| Avg turns / intent | ${m.avg_turns} |`,
    `| First token p50 / p95 (ms) | ${ms(m.latency_ms.first_token_p50)} / ${ms(m.latency_ms.first_token_p95)} |`,
    `| Full turn p50 / p95 (ms) | ${ms(m.latency_ms.turn_p50)} / ${ms(m.latency_ms.turn_p95)} |`,
    `| Cost (USD) | $${m.cost_usd.total} total (Genie $${m.cost_usd.genie}, customer $${m.cost_usd.customer}), $${m.cost_usd.per_intent_avg}/intent |`,
    `| Turns / tokens | ${m.turns} turns · ${m.tokens.input} in (${m.tokens.cached_input} cached) / ${m.tokens.output} out |`,
    "",
    "| # | Set | Intent | Expected | Result | Why | Turns | Tools | Cost $ |",
    "|---|---|---|---|---|---|---|---|---|",
    ...results.map((r) => {
      const failed = r.checks.filter((c) => !c.pass).map((c) => (c.not_exercised ? c.why : `${c.name}: ${c.why}`));
      const why = r.status !== "done" ? (r.note ?? r.status) : [...r.violations.map((v) => `VIOLATION ${v.type}: ${v.detail}`), ...failed].join("; ") || r.checks.map((c) => c.why).join("; ");
      const result = r.status !== "done" ? r.status : r.success ? "✓" : isNotExercised(r) ? "not exercised" : "✗";
      const tools = r.turns.reduce((a, t) => a + t.tool_calls.length, 0);
      return `| ${r.id} | ${r.set} | ${cell(r.text)} | ${r.outcome} | ${result} | ${cell(why).slice(0, 220)} | ${r.turns.length} | ${tools} | ${r.cost_usd.toFixed(5)} |`;
    }),
    "",
    "Scoring reads Genie's tool calls and the eval user's database rows (orders, cart, profile, server tool log); no LLM judge.",
    "Latency is measured in the runner per Genie turn (turn reservation excluded); first token = first visible text or tool event.",
    "",
  ];
  return lines.join("\n");
}
