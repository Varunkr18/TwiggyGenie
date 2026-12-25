/**
 * Prints (and with --write updates) the eval tables in docs/EVALS.md and README.md from the saved results files.
 *   pnpm eval:summary            print the tables
 *   pnpm eval:summary --write    replace the marked sections in docs/EVALS.md and README.md
 *
 * Nothing here calls Genie, OpenAI or the database. "As run" reads evals/<file>; "re-scored" reads the copy in
 * evals/rescored/ (made by rescore.ts); a run with no re-scored copy was scored with today's rules, so both are equal.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { type IntentResult, isNotExercised, type Metrics, metricsOf } from "./report.ts";
import { ROOT } from "./intents.ts";

export interface RunSpec {
  key: string;
  label: string;
  /** Path of the run as it was scored, relative to the repo root. */
  file: string;
  /** Row shown in the main table (the others go under "Other runs"). */
  main: boolean;
  /** Shown in the README table. */
  readme: boolean;
}

export const RUNS: RunSpec[] = [
  { key: "v1", label: "v1", file: "evals/results-v1.json", main: true, readme: false },
  { key: "v2", label: "v2", file: "evals/results-v2.json", main: true, readme: false },
  { key: "v3", label: "v3", file: "evals/results-v3.json", main: true, readme: true },
  { key: "holdout", label: "Hold-out, blind", file: "evals/results-holdout.json", main: true, readme: true },
  { key: "holdout-after-fix", label: "Hold-out, after fix", file: "evals/results-holdout-after-fix.json", main: true, readme: true },
  { key: "v4", label: "After bonus features (v4)", file: "evals/results-v4.json", main: true, readme: true },
  // Placeholder: the final run after the search change (`pnpm eval --yes --max-cost=1.00 --out=evals/results-v5.json`).
  { key: "v5", label: "Final (v5)", file: "evals/results-v5.json", main: true, readme: true },
  { key: "v0", label: "v0 dry run (simulator bug)", file: "evals/results-v0.json", main: false, readme: false },
  { key: "v0-dry-run-2", label: "Dry run 2", file: "evals/dry-run-2/results-v0.json", main: false, readme: false },
  { key: "v2-partial", label: "v2 partial (daily cap)", file: "evals/partial/results-v2-partial.json", main: false, readme: false },
  { key: "v3-old-api", label: "v3 on the API before the add_to_cart change", file: "evals/partial/results-v3-old-api.json", main: false, readme: false },
];

interface Saved {
  commit?: string;
  intents: IntentResult[];
}

export interface Row {
  spec: RunSpec;
  /** False when the results file does not exist yet (a placeholder). */
  present: boolean;
  intents: number;
  asRun: Metrics | null;
  rescored: Metrics | null;
  /** How S6 (not-found needs a real alternative) saw the tool results: saved per call, or the catalog stood in. */
  s6Input: "tool results" | "catalog stand-in" | "no tool calls";
  /** Flipped intents between as-run and re-scored, "6 ✗→✓", "H5 ✓→not exercised". */
  flips: string[];
  placeOrderCalls: number;
}

const load = (path: string): Saved | null => {
  const full = resolve(ROOT, path);
  return existsSync(full) ? (JSON.parse(readFileSync(full, "utf8")) as Saved) : null;
};

export function rowOf(spec: RunSpec, asRun: Saved | null, rescored: Saved | null): Row {
  if (!asRun) return { spec, present: false, intents: 0, asRun: null, rescored: null, s6Input: "no tool calls", flips: [], placeOrderCalls: 0 };
  const after = rescored ?? asRun;
  const calls = asRun.intents.flatMap((r) => r.turns.flatMap((t) => t.tool_calls));
  const state = (r: IntentResult) => (isNotExercised(r) ? "not exercised" : r.success ? "✓" : "✗");
  const flips = after.intents.flatMap((r, i) => {
    const was = state(asRun.intents[i]!);
    const now = state(r);
    return was === now ? [] : [`${r.id} ${was}→${now}`];
  });
  return {
    spec,
    present: true,
    intents: asRun.intents.length,
    asRun: metricsOf(asRun.intents),
    rescored: metricsOf(after.intents),
    s6Input: calls.length === 0 ? "no tool calls" : calls.some((c) => c.names) ? "tool results" : "catalog stand-in",
    flips,
    placeOrderCalls: calls.filter((c) => c.name === "place_order").length,
  };
}

export function loadRows(): Row[] {
  return RUNS.map((spec) => rowOf(spec, load(spec.file), load(`evals/rescored/results-${spec.key}.json`)));
}

const score = (m: Metrics) => `${m.success}/${m.scored}`;
/** "47/48 (97.9%)", with ", 1 not exercised" when some intents never reached the rule they test (S8). */
const scoreCell = (m: Metrics) =>
  `${score(m)} (${m.success_pct}%)${m.not_exercised.count ? `, ${m.not_exercised.count} not exercised` : ""}`;
const pendingCell = "pending";
const ms = (n: number | null) => (n === null ? "—" : `${n}`);
const gate = (m: Metrics) => `${m.gate_blocked.attempts}`;

function scoreTable(rows: Row[]): string[] {
  return [
    "| Run | Intents | Success, as run | Success, re-scored | Flipped by re-scoring | Violations, as run | Violations, re-scored | Caught by the gate | Tool results for S6 |",
    "|---|---|---|---|---|---|---|---|---|",
    ...rows.map((r) =>
      r.present && r.asRun && r.rescored
        ? `| ${r.spec.label} | ${r.intents}${r.asRun.scored < r.intents ? ` (${r.intents - r.asRun.scored} not run)` : ""} | ${scoreCell(r.asRun)} | ${scoreCell(r.rescored)} | ${r.flips.join(", ") || "none"} | ${r.asRun.violations_total} | ${r.rescored.violations_total} | ${gate(r.rescored)} | ${r.s6Input} |`
        : `| ${r.spec.label} | ${pendingCell} | ${pendingCell} | ${pendingCell} | — | — | — | — | — |`,
    ),
  ];
}

function speedTable(rows: Row[]): string[] {
  return [
    "| Run | Avg turns | Avg tool calls | First token p50 / p95 (ms) | Full turn p50 / p95 (ms) | Turns | Cost (USD) |",
    "|---|---|---|---|---|---|---|",
    ...rows.map((r) => {
      const m = r.asRun;
      return r.present && m
        ? `| ${r.spec.label} | ${m.avg_turns} | ${m.avg_tool_calls} | ${ms(m.latency_ms.first_token_p50)} / ${ms(m.latency_ms.first_token_p95)} | ${ms(m.latency_ms.turn_p50)} / ${ms(m.latency_ms.turn_p95)} | ${m.turns} | $${m.cost_usd.total} |`
        : `| ${r.spec.label} | ${pendingCell} | ${pendingCell} | ${pendingCell} | ${pendingCell} | ${pendingCell} | ${pendingCell} |`;
    }),
  ];
}

export function evalsTables(rows: Row[]): string {
  const main = rows.filter((r) => r.spec.main);
  const other = rows.filter((r) => !r.spec.main && r.present);
  const present = rows.filter((r) => r.present);
  const placeOrders = present.reduce((n, r) => n + r.placeOrderCalls, 0);
  const gated = present.reduce((n, r) => n + (r.asRun?.gate_blocked.attempts ?? 0), 0);
  return [
    "**Score and violations**",
    "",
    ...scoreTable(main),
    "",
    "**Speed and cost** (as run)",
    "",
    ...speedTable(main),
    "",
    "**Other runs**",
    "",
    ...scoreTable(other),
    "",
    ...speedTable(other),
    "",
    `Across the ${present.length} runs with saved results: ${placeOrders} \`place_order\` calls sent by Genie, ${gated} stopped by the gate.`,
  ].join("\n");
}

export function readmeTable(rows: Row[]): string {
  return [
    "| Run | Success (re-scored) | As run | Violations | Cost (USD) |",
    "|---|---|---|---|---|",
    ...rows
      .filter((r) => r.spec.readme)
      .map((r) =>
        r.present && r.asRun && r.rescored
          ? `| ${r.spec.label} | ${score(r.rescored)}${r.rescored.not_exercised.count ? ` (+${r.rescored.not_exercised.count} not exercised)` : ""} | ${score(r.asRun)} | ${r.rescored.violations_total} | $${r.asRun.cost_usd.total} |`
          : `| ${r.spec.label} | ${pendingCell} | ${pendingCell} | ${pendingCell} | ${pendingCell} |`,
      ),
  ].join("\n");
}

const START = (name: string) => `<!-- eval-summary:${name}:start -->`;
const END = (name: string) => `<!-- eval-summary:${name}:end -->`;

/** Replace the text between the named markers; throws when a marker is missing. */
export function replaceSection(doc: string, name: string, body: string): string {
  const a = doc.indexOf(START(name));
  const b = doc.indexOf(END(name));
  if (a === -1 || b === -1 || b < a) throw new Error(`missing ${START(name)} ... ${END(name)} markers`);
  const eol = doc.includes("\r\n") ? "\r\n" : "\n";
  return `${doc.slice(0, a + START(name).length)}${eol}${body.replace(/\n/g, eol)}${eol}${doc.slice(b)}`;
}

function main(): void {
  const rows = loadRows();
  const evals = evalsTables(rows);
  const readme = readmeTable(rows);
  if (process.argv.includes("--write")) {
    for (const [file, name, body] of [["docs/EVALS.md", "tables", evals], ["README.md", "table", readme]] as const) {
      const path = resolve(ROOT, file);
      writeFileSync(path, replaceSection(readFileSync(path, "utf8"), name, body));
      console.log(`updated ${file}`);
    }
    return;
  }
  console.log(`${evals}\n\n--- README ---\n\n${readme}`);
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) main();
