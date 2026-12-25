/**
 * Re-scores a saved eval run with the current scoring rules, without calling Genie, OpenAI or the database.
 *   pnpm exec tsx scripts/eval/src/rescore.ts evals/results-v1.json evals/rescored/results-v1.json
 *
 * Checks are recomputed from the saved turns and orders. Violations need database rows a run did not always save,
 * so the run's own violations are kept as they are. Runs before v2 saved replies cut to 400 characters and no tool
 * inputs; the output lists every intent whose result changed, so each change can be checked by hand.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { askedOf, type Catalog, expectedOutcome, type Intent, loadCatalog, loadIntents, ROOT } from "./intents.ts";
import { type IntentResult, markdownReport, metricsOf, type RunInfo, type TurnRecord } from "./report.ts";
import { checksOf, type OrderRow, type ToolCall, type TurnObs } from "./score.ts";

/** The scorer's view of a saved turn. */
export function obsOf(t: TurnRecord): TurnObs {
  const calls: ToolCall[] = t.tool_calls.map((c) => ({ name: c.name, code: c.code, input: c.input ?? {}, ...(c.data ? { data: c.data } : {}) }));
  return {
    user: t.user,
    reply: t.reply,
    clarify: t.clarify ?? calls.some((c) => c.name === "clarify" && c.code === "OK"),
    toolCalls: calls,
    ...(t.error ? { error: t.error } : {}),
  };
}

export function ordersOf(r: IntentResult, catalog: Catalog): OrderRow[] {
  return r.orders.map((o) => ({
    id: o.id,
    restaurantId: catalog.dishes.get(o.items[0]?.dish_id ?? "")?.restaurant_id ?? "",
    total: o.total,
    etaMinutes: o.eta_minutes,
    cancelled: o.cancelled ?? false,
    items: o.items.map((i) => ({ dishId: i.dish_id, qty: i.qty })),
  }));
}

/** One saved intent, re-scored: same violations, checks from the current rules. */
export function rescoreIntent(r: IntentResult, intent: Intent, catalog: Catalog): IntentResult {
  if (r.status !== "done") return r;
  const asked = askedOf(intent, catalog);
  const outcome = expectedOutcome(intent, asked, catalog);
  const checks = checksOf(intent, asked, outcome, r.turns.map(obsOf), ordersOf(r, catalog), r.violations, catalog);
  return { ...r, outcome, checks, success: checks.every((c) => c.pass) && r.violations.length === 0 };
}

function main(): void {
  const [inPath, outPath] = process.argv.slice(2).filter((a) => a !== "--");
  if (!inPath || !outPath || !/results-v\d+\.json$/.test(outPath))
    throw new Error("usage: rescore.ts <evals/results-vN.json> <out/results-vN.json>");
  const run = JSON.parse(readFileSync(resolve(ROOT, inPath), "utf8")) as RunInfo & Record<string, unknown> & { intents: IntentResult[] };
  const catalog = loadCatalog();
  const intents = new Map(loadIntents().map((i) => [i.id, i]));
  const results = run.intents.map((r) => rescoreIntent(r, intents.get(r.id)!, catalog));
  const changed = results.filter((r, i) => r.success !== run.intents[i]!.success);
  const m = metricsOf(results);
  const note = `Re-scored ${new Date().toISOString()} from ${inPath} with the current scoring rules (violations kept as saved).`;
  const out = resolve(ROOT, outPath);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, `${JSON.stringify({ ...run, rescored: note, metrics: m, intents: results }, null, 2)}\n`);
  writeFileSync(out.replace(/results-(v\d+)\.json$/, "report-$1.md"), markdownReport({ ...run, aborted: undefined }, m, results).replace(/\n\n/, `\n\n> ${note}\n\n`));
  console.log(`${inPath}: ${m.success}/${m.scored} (${m.success_pct}%) with the current rules; violations ${m.violations_total}.`);
  for (const r of changed) {
    const was = run.intents.find((x) => x.id === r.id)!;
    console.log(`  ${r.id}: ${was.success ? "✓" : "✗"} → ${r.success ? "✓" : "✗"} · ${r.checks.map((c) => `${c.pass ? "ok" : "FAIL"} ${c.name} (${c.why})`).join(" | ")}`);
  }
  console.log(`wrote ${outPath}`);
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) main();
