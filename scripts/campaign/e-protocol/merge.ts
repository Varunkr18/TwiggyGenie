// Area E: merges out/*.json (one per script) into docs/notes/campaign/E-protocol.results.json and prints the coverage table.
// Run: pnpm exec tsx scripts/campaign/e-protocol/merge.ts
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "../lib/data.ts";
import { OUT_DIR, type CheckResult } from "./common.ts";

const all: { script: string; checks: CheckResult[] }[] = readdirSync(OUT_DIR).filter((f) => f.endsWith(".json")).sort().map((f) => JSON.parse(readFileSync(join(OUT_DIR, f), "utf8")));
// group per-property rows into families to keep the table readable
const family = (c: string) => c.replace(/^annotation .*/, "tools-list: annotations").replace(/^server instructions: .*/, "tools-list: server instructions").replace(/^place_order: B with .*/, "isolation: place_order cross-user").replace(/^(track|cancel)_order: B with .*/, "isolation: track/cancel cross-user");
const fam = new Map<string, { combinations: number; passed: number; failed: number }>();
for (const s of all) for (const c of s.checks) {
  const k = `${s.script} | ${family(c.check)}`;
  const f = fam.get(k) ?? { combinations: 0, passed: 0, failed: 0 };
  f.combinations += c.combinations; f.passed += c.passed; f.failed += c.failed; fam.set(k, f);
}
console.log("script | check | combinations | passed | failed");
for (const [k, v] of fam) console.log(`${k} | ${v.combinations} | ${v.passed} | ${v.failed}`);
const tot = [...fam.values()].reduce((a, v) => ({ c: a.c + v.combinations, p: a.p + v.passed, f: a.f + v.failed }), { c: 0, p: 0, f: 0 });
console.log(`TOTAL ${tot.c} combinations, ${tot.p} passed, ${tot.f} failed`);
writeFileSync(join(ROOT, "docs", "notes", "campaign", "E-protocol.results.json"), JSON.stringify({ area: "E protocol/auth/isolation/robustness/performance", totals: tot, scripts: all }, null, 2));
