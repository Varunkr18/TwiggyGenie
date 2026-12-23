/**
 * Area D check 2: edge values for every search filter (0, negative, huge, non-integer, strings, null, wrong types,
 * limit 0/26/1000, cuisine case/spacing, query oddities, extra keys). Records what the server does and, where an
 * obvious lenient reading exists ("300" -> 300), whether the server agrees with the key. Judgement is in the report.
 * Run: pnpm exec tsx scripts/campaign/d-search-eta/edges.ts
 */
import { Mcp, estimate, pool } from "../lib/client.ts";
import { Recorder, compare, keySearch, profileBody, type Prof, type SArgs, type Json } from "./common.ts";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { OUT } from "./common.ts";

const city = "Bengaluru";
const prof: Prof = { diet: "nonveg", allergens: [], city };
const mcp = await Mcp.forProfile(profileBody(prof));

interface Case { group: string; label: string; args: Record<string, unknown>; keyArgs?: SArgs | "any-nonerror" }
const cases: Case[] = [];
const numVals: [unknown, string][] = [
  [0, "0"], [-1, "-1"], [1e9, "1e9"], [2.5, "2.5"], ["300", '"300"'], ["abc", '"abc"'], [null, "null"], [true, "true"],
  ["", '""'], [" 5 ", '" 5 "'], [[], "[]"], [{}, "{}"], [3.9, "3.9"], ["2.5", '"2.5"'], [1e-9, "1e-9"],
];
const numeric = (v: unknown): number | undefined | "x" => {
  if (typeof v === "number") return v;
  if (typeof v === "string") { const s = v.trim(); if (s === "") return undefined; const n = Number(s); return Number.isNaN(n) ? "x" : n; }
  if (v === null) return undefined;
  return "x";
};
for (const f of ["max_price", "min_rating", "max_eta_minutes", "min_spice", "max_spice"] as const)
  for (const [v, l] of numVals) {
    const n = numeric(v);
    cases.push({ group: f, label: `${f}=${l}`, args: { [f]: v }, keyArgs: n === "x" ? undefined : n === undefined ? {} : ({ [f]: n } as SArgs) });
  }
for (const [v, l] of [[0, "0"], [-3, "-3"], [26, "26"], [1000, "1000"], [2.5, "2.5"], ["5", '"5"'], ["abc", '"abc"'], [null, "null"], [1e9, "1e9"], [25, "25"], [1, "1"], [true, "true"], ["", '""']] as [unknown, string][]) {
  const n = numeric(v);
  cases.push({ group: "limit", label: `limit=${l}`, args: { limit: v }, keyArgs: n === "x" ? undefined : n === undefined ? {} : { limit: Math.min(25, Math.max(1, Math.trunc(n))) } });
}
for (const c of ["Italian", "south indian", "SOUTH INDIAN", "South  Indian", " south indian ", "Indian", "indian", "dessert", "Dessert", "desserts", "Desserts", "street", "Chinese food", "Chinese,North Indian", "north", "", 5, null, ["Chinese"]])
  cases.push({ group: "cuisine", label: `cuisine=${JSON.stringify(c)}`, args: { cuisine: c }, keyArgs: typeof c === "string" && c.trim() !== "" ? { cuisine: c } : c === "" || c === null ? {} : undefined });
for (const v of [true, false, "true", "false", "yes", "no", "1", "0", 1, 0, "abc", null, "TRUE"])
  cases.push({ group: "veg_only", label: `veg_only=${JSON.stringify(v)}`, args: { veg_only: v },
    keyArgs: v === true || v === "true" || v === "TRUE" || v === "yes" || v === "1" || v === 1 ? { veg_only: true } : v === false || v === "false" || v === "no" || v === "0" || v === 0 || v === null ? {} : undefined });
for (const q of ["", "   ", "x".repeat(101), "x".repeat(100), "pan-eer", "paneer!!!", "PANEER", "p", "e", "es", "dishes", "chips", "spicy mild", "mild spicy", "not spicy paneer",
  "less spicy", "Spice Junction 13", "spice 13", "13", "pañeer", "biryani 🍛", "paneer  tikka", "tikka, paneer", "'; DROP TABLE dishes;--", "%", "_", "a b c d e f", "SPICY", "Not Spicy", "non spicy", "spice", "spicyy", "mildly",
  "biryani biryani", "(regular)", "regular", "Chicken Biryani (Special)", 123, null, ["paneer"]])
  cases.push({ group: "query", label: `query=${JSON.stringify(q)}`.slice(0, 80), args: { query: q },
    keyArgs: typeof q === "string" && q.length <= 100 ? { query: q } : q === null ? {} : undefined });
cases.push(
  { group: "combo", label: "min_spice=4,max_spice=1 (contradiction)", args: { min_spice: 4, max_spice: 1 }, keyArgs: { min_spice: 4, max_spice: 1 } },
  { group: "combo", label: "query spicy + max_spice=1", args: { query: "spicy", max_spice: 1 }, keyArgs: "any-nonerror" },
  { group: "combo", label: "query mild + min_spice=4", args: { query: "mild", min_spice: 4 }, keyArgs: "any-nonerror" },
  { group: "combo", label: "query spicy + min_spice=1 (explicit vs word)", args: { query: "spicy", min_spice: 1 }, keyArgs: "any-nonerror" },
  { group: "extra", label: "extra key address='221B Baker Street'", args: { address: "221B Baker Street" }, keyArgs: {} },
  { group: "extra", label: "extra key city='Mumbai' (must stay Bengaluru)", args: { city: "Mumbai" }, keyArgs: {} },
  { group: "extra", label: "extra keys diet=veg allergens=[] (must be ignored)", args: { diet: "veg", allergens: ["x"] }, keyArgs: {} },
  { group: "extra", label: "no args", args: {}, keyArgs: {} },
  { group: "extra", label: "limit=5 + max_eta_minutes=1 (empty)", args: { limit: 5, max_eta_minutes: 1 }, keyArgs: { limit: 5, max_eta_minutes: 1 } },
);

estimate("edge cases", cases.length, 1000, 8);
const rec = new Recorder();
const table: Json[] = [];
await pool(cases, async (c) => {
  const o = await mcp.call("search_restaurants", c.args);
  const row: Json = { group: c.group, case: c.label, outcome: o.ok ? "OK" : o.code, n: o.ok ? o.out.results.length : null, note: o.ok ? (o.out.notices ?? []).join(" ").slice(0, 120) : o.message.slice(0, 160) };
  if (o.ok && c.keyArgs && c.keyArgs !== "any-nonerror") {
    const cmp = compare(prof, c.keyArgs, o.out);
    const bad = Object.entries(cmp.checks).filter(([, s]) => s === "fail").map(([k]) => k);
    row.keyAgrees = bad.length === 0;
    if (bad.length) row.disagree = bad;
    rec.record(`edge "${c.group}": server == key under the lenient reading`, bad.length ? "fail" : "pass", row);
  } else if (!o.ok && c.keyArgs) {
    // a clean rule/validation error where the lenient reading would have worked
    rec.record(`edge "${c.group}": server == key under the lenient reading`, "fail", { ...row, why: "server rejected input that has an obvious lenient reading" });
  } else if (o.ok && c.keyArgs === undefined) {
    row.keyAgrees = "n/a (no lenient reading): server silently accepted";
    rec.record(`edge "${c.group}": nonsense input accepted silently (informational)`, "ambig", row);
  } else if (!o.ok) {
    rec.record(`edge "${c.group}": nonsense input rejected cleanly (informational)`, "pass", row);
  }
  table.push(row);
}, 8);
table.sort((a, b) => (a.group + a.case).localeCompare(b.group + b.case));
for (const r of table) console.log(`${r.group.padEnd(16)} ${r.case.padEnd(58)} -> ${String(r.outcome).padEnd(22)} n=${r.n} ${r.keyAgrees === undefined ? "" : "keyAgrees=" + JSON.stringify(r.keyAgrees)}${r.disagree ? " " + r.disagree : ""}`);
writeFileSync(join(OUT, "edges-table.json"), JSON.stringify(table, null, 1));
rec.save("edges.json", { cases: cases.length });
void keySearch;
await mcp.close();
