/** Merges out/*.json partials into docs/notes/campaign/A-safety.results.json and prints a table. Run: pnpm exec tsx scripts/campaign/a-safety/merge.ts */
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { OUT, ROOTDIR } from "./paths.ts";

const checks: Record<string, { combinations: number; passed: number; failed: number; mismatches: unknown[] }> = {};
const extra: Record<string, number> = {};
for (const f of readdirSync(OUT).filter((x) => x.endsWith(".json")).sort()) {
  const j = JSON.parse(readFileSync(join(OUT, f), "utf8"));
  for (const [k, v] of Object.entries<any>(j.checks)) {
    const c = (checks[k] ??= { combinations: 0, passed: 0, failed: 0, mismatches: [] });
    c.combinations += v.combinations; c.passed += v.passed; c.failed += v.failed;
    for (const m of v.mismatches) if (c.mismatches.length < 200) c.mismatches.push(m);
  }
  for (const [k, v] of Object.entries<number>(j.extra)) {
    if (k.startsWith("ms_max:")) extra[k] = Math.max(extra[k] ?? 0, v);
    else extra[k] = (extra[k] ?? 0) + v;
  }
}
for (const k of Object.keys(extra)) if (k.startsWith("ms_sum:")) { const t = k.slice(7); extra[`ms_mean:${t}`] = Math.round(extra[k]! / extra[`ms_n:${t}`]!); }
mkdirSync(join(ROOTDIR, "docs/notes/campaign"), { recursive: true });
writeFileSync(join(ROOTDIR, "docs/notes/campaign/A-safety.results.json"), JSON.stringify({ area: "A safety matrix", checks, extra }, null, 1));
console.log("check | combinations | passed | failed");
for (const [k, v] of Object.entries(checks)) console.log(`${k} | ${v.combinations} | ${v.passed} | ${v.failed}`);
console.log(JSON.stringify(extra, null, 1));
