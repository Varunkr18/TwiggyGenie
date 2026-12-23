// Area E / check 6: latency per tool (sequential, one fresh user): p50/p95/max over 20 calls each, all 8 tools.
// Self-contained and re-runnable; run it alone for clean numbers. Writes docs/notes/campaign/E-perf.json.
// Run: pnpm exec tsx scripts/campaign/e-protocol/perf.ts
// Notes: each call round-trips the server over a fresh HTTP request (stateless /mcp). place_order is measured on
// 20 separate previews (20 orders, cancelled afterwards); cancel_order on a fresh order placed just before each call (untimed setup); track_order on an existing order.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { estimate, evalTokenRaw, Mcp, percentiles } from "../lib/client.ts";
import { dishes, restaurants, ROOT } from "../lib/data.ts";

const N = Number(process.env.PERF_N ?? 20);
const city = "Bengaluru";
estimate("perf", N * 8 + N * 7, 1500, 1);
const t0 = performance.now();
const tokenMs: number[] = [];
const tk = await evalTokenRaw({ diet: "nonveg", allergens: [], city, budget: 100000 });
tokenMs.push(tk.ms);
const m = await Mcp.connect(tk.body.token);
const open = restaurants.filter((r) => r.city === city && r.is_open);
const rA = open[0]!, rB = open[1]!;
const dA = dishes.filter((d) => d.restaurant_id === rA.id).sort((a, b) => a.price - b.price)[0]!;
const dB = dishes.filter((d) => d.restaurant_id === rB.id).sort((a, b) => a.price - b.price)[0]!;
const ms: Record<string, number[]> = Object.fromEntries(["search_restaurants", "get_menu", "add_to_cart", "view_cart", "preview_order", "place_order", "track_order", "cancel_order"].map((k) => [k, []]));
const errs: Record<string, number> = {};
const timed = async (tool: string, args: Record<string, unknown> = {}) => {
  const r = await m.call(tool, args);
  ms[tool]!.push(r.ms);
  if (!r.ok) errs[`${tool}:${r.code}`] = (errs[`${tool}:${r.code}`] ?? 0) + 1;
  return r;
};
const queries = ["biryani", "paneer", "dosa", "pizza", "chicken", "burger", "spicy", "noodles", "cake", "thali"];
for (let i = 0; i < N; i++) await timed("search_restaurants", { query: queries[i % queries.length] });
for (let i = 0; i < N; i++) await timed("get_menu", { restaurant_id: open[i % open.length]!.id });
for (let i = 0; i < N; i++) await timed("add_to_cart", { dish_id: dA.id, quantity: 1, mode: "set", replace_cart: i === 0 });
for (let i = 0; i < N; i++) await timed("view_cart");
const orders: string[] = [];
for (let i = 0; i < N; i++) {
  const p = await timed("preview_order");
  if (!p.ok) continue;
  const pl = await timed("place_order", { confirmation_id: p.out.confirmation_id });
  if (pl.ok) {
    orders.push(pl.out.order_id);
    await m.call("add_to_cart", { dish_id: i % 2 ? dA.id : dB.id, quantity: 1, mode: "set", replace_cart: true }); // untimed: refill the cart
  }
}
for (let i = 0; i < N; i++) await timed("track_order", orders.length ? { order_id: orders[i % orders.length] } : {});
// cancel_order: under SIM_SPEED old orders are already OUT_FOR_DELIVERY, so place a fresh order right before each timed cancel.
for (let i = 0; i < N; i++) {
  await m.call("add_to_cart", { dish_id: dA.id, quantity: 1, mode: "set", replace_cart: true });
  const p = await m.call("preview_order");
  const pl = p.ok ? await m.call("place_order", { confirmation_id: p.out.confirmation_id }) : null;
  if (pl?.ok) await timed("cancel_order", { order_id: pl.out.order_id });
}

const table: Record<string, ReturnType<typeof percentiles>> = {};
console.log("\ntool                 n    p50    p95    max  (ms)");
for (const [k, v] of Object.entries(ms)) {
  table[k] = percentiles(v);
  console.log(`${k.padEnd(20)} ${String(table[k]!.n).padStart(2)} ${String(table[k]!.p50).padStart(6)} ${String(table[k]!.p95).padStart(6)} ${String(table[k]!.max).padStart(6)}`);
}
console.log("errors (should be none):", JSON.stringify(errs));
const out = {
  ran_at: new Date().toISOString(),
  conditions: process.env.PERF_NOTE ?? "unknown load (set PERF_NOTE to describe, e.g. 'alone')",
  base: process.env.CAMPAIGN_BASE ?? "http://localhost:4100",
  calls_per_tool: N, concurrency: 1, eval_token_ms: tokenMs[0], errors: errs, tools: table,
  total_seconds: Math.round((performance.now() - t0) / 1000),
};
writeFileSync(join(ROOT, "docs", "notes", "campaign", "E-perf.json"), JSON.stringify(out, null, 2));
console.log(`wrote docs/notes/campaign/E-perf.json (${out.total_seconds}s)`);
await m.close();
