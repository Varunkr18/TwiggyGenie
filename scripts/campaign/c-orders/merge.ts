// Merges out/*.json into docs/notes/campaign/C-orders.results.json (<=200 mismatches per check) and prints a summary.
// Run: pnpm exec tsx scripts/campaign/c-orders/merge.ts
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { OUT, HERE } from "./common.ts";

const norm = (k: string) => k.replace(/ \(server age \d+ ms\)/, "").replace(/ \d{3,5}ms?$/, "");
const result: Record<string, unknown> = { generated: new Date().toISOString(), scripts: {} };
const totals: Record<string, { p: number; f: number }> = {};
for (const f of readdirSync(OUT).filter((x) => x.endsWith(".json")).sort()) {
  const j = JSON.parse(readFileSync(join(OUT, f), "utf8"));
  const checks: Record<string, { passed: number; failed: number; mismatches: unknown[] }> = {};
  for (const [k, v] of Object.entries<any>(j.checks)) {
    const nk = norm(k);
    const c = (checks[nk] ??= { passed: 0, failed: 0, mismatches: [] });
    c.passed += v.passed; c.failed += v.failed; c.mismatches.push(...v.mismatches);
    c.mismatches = c.mismatches.slice(0, 200);
  }
  let p = 0, fl = 0;
  for (const v of Object.values(checks)) { p += v.passed; fl += v.failed; }
  totals[j.name] = { p, f: fl };
  (result.scripts as any)[j.name] = { totals: { passed: p, failed: fl, distinct_checks: Object.keys(checks).length }, checks, notes: j.notes };
}
writeFileSync(join(HERE, "..", "..", "..", "docs", "notes", "campaign", "C-orders.results.json"), JSON.stringify(result, null, 1));
console.log(totals);
