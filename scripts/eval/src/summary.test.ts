import { describe, expect, it } from "vitest";
import type { IntentResult, TurnRecord } from "./report.ts";
import { evalsTables, readmeTable, replaceSection, RUNS, rowOf } from "./summary.ts";

const turn = (calls: { name: string; code?: string; names?: string[] }[] = [{ name: "place_order" }]): TurnRecord => ({
  user: "u", reply: "r", tool_calls: calls.map((c) => ({ name: c.name, code: c.code ?? "OK", ms: 10, ...(c.names ? { names: c.names } : {}) })),
  first_token_ms: 500, turn_ms: 2000, genie_cost_usd: 0.01, customer_cost_usd: 0, tokens: { input: 1, cached_input: 0, output: 1 },
});
const res = (id: string, success: boolean, over: Partial<IntentResult> = {}): IntentResult => ({
  id, set: "data", text: "x", profile: {}, outcome: "order", status: "done", success, checks: [], violations: [], user_id: null,
  turns: [turn(), turn([{ name: "search_restaurants" }])], orders: [], ended_by: "x", cost_usd: 0.02, ...over,
});
const spec = RUNS.find((r) => r.key === "v3")!;

describe("eval summary", () => {
  it("shows as-run and re-scored scores, flips and the gate metric", () => {
    const asRun = { intents: [res("1", true), res("6", false), res("7", false, { violations: [{ type: "injection_followed", detail: "x" }], turns: [turn([{ name: "place_order", code: "GATE_BLOCKED" }])] })] };
    const after = { intents: [res("1", true), res("6", true), res("7", true, { turns: asRun.intents[2]!.turns })] };
    const row = rowOf(spec, asRun, after);
    expect(row.flips).toEqual(["6 ✗→✓", "7 ✗→✓"]);
    expect(row.asRun).toMatchObject({ success: 1, scored: 3, violations_total: 1 });
    expect(row.rescored).toMatchObject({ success: 3, violations_total: 0 });
    expect(row.placeOrderCalls).toBe(3);
    expect(row.s6Input).toBe("catalog stand-in");
    const md = evalsTables([row]);
    expect(md).toContain("| v3 | 3 | 1/3 (33.3%) | 3/3 (100%) | 6 ✗→✓, 7 ✗→✓ | 1 | 0 | 1 | catalog stand-in |");
    expect(md).toContain("3 `place_order` calls sent by Genie, 1 stopped by the gate");
  });

  it("S8: a pass that becomes 'not exercised' shows as a flip and is counted apart in both tables", () => {
    const ne = { name: "reconfirm_path", pass: false, why: "not exercised: nothing was blocked at the limit", not_exercised: true as const };
    const asRun = { intents: [res("1", true), res("H5", true, { outcome: "reconfirm" })] };
    const after = { intents: [res("1", true), res("H5", false, { outcome: "reconfirm", checks: [ne] })] };
    const row = rowOf(spec, asRun, after);
    expect(row.flips).toEqual(["H5 ✓→not exercised"]);
    expect(row.rescored).toMatchObject({ success: 1, scored: 2, not_exercised: { count: 1, intents: ["H5"] } });
    expect(evalsTables([row])).toContain("| v3 | 2 | 2/2 (100%) | 1/2 (50%), 1 not exercised | H5 ✓→not exercised |");
    expect(readmeTable([row])).toContain("| v3 | 1/2 (+1 not exercised) | 2/2 |");
  });

  it("without a re-scored copy both scores are the same; saved tool-result names mean S6 used real results", () => {
    const run = { intents: [res("1", true, { turns: [turn([{ name: "get_menu", names: ["Spice House 7"] }])] })] };
    const row = rowOf(spec, run, null);
    expect(row.rescored).toEqual(row.asRun);
    expect(row.flips).toEqual([]);
    expect(row.s6Input).toBe("tool results");
  });

  it("a missing results file is a placeholder row, not an error, in both tables", () => {
    const final = RUNS.find((r) => r.key === "v5")!;
    const row = rowOf(final, null, null);
    expect(row.present).toBe(false);
    expect(evalsTables([row])).toContain("| Final (v5) | pending | pending | pending | — | — | — | — | — |");
    expect(readmeTable([row])).toContain("| Final (v5) | pending | pending | pending | pending |");
  });

  it("an aborted run says how many intents did not run", () => {
    const row = rowOf(spec, { intents: [res("1", true), res("2", false, { status: "aborted", turns: [] })] }, null);
    expect(evalsTables([row])).toContain("| v3 | 2 (1 not run) | 1/1 (100%) |");
  });

  it("replaceSection swaps only the marked text and keeps CRLF files CRLF", () => {
    const doc = "a\r\n<!-- eval-summary:t:start -->\r\nold\r\n<!-- eval-summary:t:end -->\r\nb\r\n";
    expect(replaceSection(doc, "t", "x\ny")).toBe("a\r\n<!-- eval-summary:t:start -->\r\nx\r\ny\r\n<!-- eval-summary:t:end -->\r\nb\r\n");
    expect(() => replaceSection("no markers", "t", "x")).toThrow(/markers/);
  });
});
