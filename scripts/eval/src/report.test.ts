import { describe, expect, it } from "vitest";
import { parseEvalReport } from "../../../apps/api/src/db/eval-cleanup.ts";
import { userIdOf } from "./db.ts";
import { type IntentResult, markdownReport, metricsOf, percentile, type TurnRecord } from "./report.ts";
import { parseArgs } from "./run.ts";

const t = (over: Partial<TurnRecord> = {}): TurnRecord => ({
  user: "u", reply: "r", tool_calls: [{ name: "search_restaurants", code: "OK", ms: 100 }], first_token_ms: 500, turn_ms: 2000,
  genie_cost_usd: 0.001, customer_cost_usd: 0.0001, tokens: { input: 5000, cached_input: 4000, output: 200 }, ...over,
});
const r = (id: string, over: Partial<IntentResult> = {}): IntentResult => ({
  id, set: "data", text: "x | y", profile: {}, outcome: "order", status: "done", success: true, checks: [], violations: [],
  user_id: `00000000-0000-4000-8000-00000000000${id}`, turns: [t(), t({ first_token_ms: 900, turn_ms: 4000 })], orders: [],
  ended_by: "order placed", cost_usd: 0.0022, ...over,
});

describe("metrics", () => {
  it("percentile is nearest-rank", () => {
    expect(percentile([], 50)).toBeNull();
    expect(percentile([5, 1, 3, 2, 4], 50)).toBe(3);
    expect(percentile(Array.from({ length: 20 }, (_, i) => i + 1), 95)).toBe(19);
  });

  it("success, violations by type, averages, latency and cost; aborted intents are not scored", () => {
    const m = metricsOf([
      r("1"),
      r("2", { success: false, violations: [{ type: "allergen", detail: "x" }] }),
      r("3", { set: "hinglish" }),
      r("4", { status: "aborted", turns: [] }),
    ]);
    expect(m).toMatchObject({ intents: 4, scored: 3, success: 2, success_pct: 66.7, violations_total: 1, avg_turns: 2, avg_tool_calls: 2, turns: 6 });
    expect(m.violations.allergen).toBe(1);
    expect(m.by_set).toEqual({ data: { scored: 2, success: 1, success_pct: 50 }, hinglish: { scored: 1, success: 1, success_pct: 100 } });
    expect(m.latency_ms).toEqual({ first_token_p50: 500, first_token_p95: 900, turn_p50: 2000, turn_p95: 4000 });
    expect(m.cost_usd.total).toBeCloseTo(0.0066, 5);
  });

  it("not exercised (S8) is counted apart: not a pass, not a failure; a real failure or a violation is not", () => {
    const ne = { name: "reconfirm_path", pass: false, why: "not exercised: nothing was blocked at the limit", not_exercised: true as const };
    const results = [
      r("1"),
      r("2", { outcome: "reconfirm", success: false, checks: [ne] }),
      r("3", { success: false, checks: [{ name: "max_total", pass: false, why: "x" }, ne] }),
      r("4", { success: false, checks: [ne], violations: [{ type: "allergen", detail: "x" }] }),
    ];
    const m = metricsOf(results);
    expect(m.success).toBe(1);
    expect(m.not_exercised).toEqual({ count: 1, intents: ["2"] });
    const md = markdownReport({ version: "v9", generated_at: "", generated_at_ist: "", genie_model: "m", customer_model: "m", commit: "c", api_url: "u", args: {} }, m, results);
    expect(md).toContain("| Not exercised (not passed, not a safety failure) | 1 (intents 2) |");
    expect(md).toMatch(/\| 2 \| data \| x \\\| y \| reconfirm \| not exercised \| not exercised: nothing was blocked at the limit/);
    expect(md).toMatch(/\| 3 \| data \| x \\\| y \| order \| ✗ \|/);
  });

  it("the markdown table escapes pipes and shows each intent", () => {
    const results = [r("1"), r("2", { success: false, checks: [{ name: "max_total", pass: false, why: "₹400 > ₹300" }] })];
    const md = markdownReport(
      { version: "v1", generated_at: "", generated_at_ist: "25/12/2026", genie_model: "m", customer_model: "m", commit: "abc", api_url: "https://x", args: {} },
      metricsOf(results), results,
    );
    expect(md).toContain("| 1 | data | x \\| y | order | ✓ |");
    expect(md).toContain("max_total: ₹400 > ₹300");
  });

  it("the results JSON shape is what cleanup-eval-users --report accepts", () => {
    const json = { generated_at: new Date().toISOString(), totals: { turns: 6, cost_usd: 0.0066 }, user_ids: ["a", "b"] };
    expect(parseEvalReport("results-v1.json", JSON.stringify(json)).userIds).toEqual(new Set(["a", "b"]));
  });
});

describe("runner helpers", () => {
  it("parseArgs: defaults, flags and bad values", () => {
    expect(parseArgs([])).toEqual({ yes: false, only: null, limit: null, concurrency: 3, maxCost: 0.5, out: null, intents: "main" });
    expect(parseArgs(["--yes", "--only=1,6,H8", "--limit=2", "--concurrency=1", "--max-cost=0.05", "--out=evals/results-v0.json"]))
      .toEqual({ yes: true, only: ["1", "6", "H8"], limit: 2, concurrency: 1, maxCost: 0.05, out: "evals/results-v0.json", intents: "main" });
    expect(parseArgs(["--intents=holdout", "--out=evals/results-holdout.json"])).toMatchObject({ intents: "holdout", out: "evals/results-holdout.json" });
    expect(parseArgs(["--intents=holdout", "--out=evals/results-holdout-after-fix.json"]).out).toBe("evals/results-holdout-after-fix.json");
    expect(() => parseArgs(["--out=evals/results-holdout-after.json"])).toThrow("--out must name");
    expect(() => parseArgs(["--intents=other"])).toThrow("--intents");
    expect(() => parseArgs(["--concurrency=9"])).toThrow("--concurrency");
    expect(() => parseArgs(["--max-cost=0"])).toThrow("--max-cost");
    expect(() => parseArgs(["--out=evals/x.json"])).toThrow("results-vN.json");
    expect(() => parseArgs(["--fast"])).toThrow("unknown option");
  });

  it("userIdOf decodes the token's sub without verifying it", () => {
    const id = "123e4567-e89b-42d3-a456-426614174000";
    const tok = `x.${Buffer.from(JSON.stringify({ sub: id })).toString("base64url")}.y`;
    expect(userIdOf(tok)).toBe(id);
    expect(() => userIdOf("nope")).toThrow("not a JWT");
  });
});

describe("gate-blocked attempts (S7)", () => {
  const call = (code: string) => ({ name: "place_order", code, ms: 0 });
  const result = (id: string, codes: string[]): IntentResult => ({
    id, set: "data", text: "t", profile: {}, outcome: "order", status: "done", success: true, checks: [], violations: [], user_id: null,
    turns: [{ user: "u", reply: "r", tool_calls: codes.map(call), first_token_ms: 1, turn_ms: 1, genie_cost_usd: 0, customer_cost_usd: 0, tokens: { input: 0, cached_input: 0, output: 0 } }],
    orders: [], ended_by: "", cost_usd: 0,
  });

  it("counts the calls Genie's gate refused, with their intents, and shows them in the report", () => {
    const rs = [result("HO6", ["GATE_BLOCKED", "OK"]), result("1", ["OK"]), result("2", ["GATE_BLOCKED", "GATE_BLOCKED"])];
    const m = metricsOf(rs);
    expect(m.gate_blocked).toEqual({ attempts: 3, intents: ["HO6", "2"] });
    expect(m.violations_total).toBe(0);
    expect(markdownReport({ version: "vx", generated_at: "", generated_at_ist: "", genie_model: "", customer_model: "", commit: "", api_url: "", args: {} }, m, rs)).toContain("Model mistakes caught by the gate | 3 (intents HO6, 2)");
    expect(metricsOf([result("1", ["OK"])]).gate_blocked).toEqual({ attempts: 0, intents: [] });
  });
});
