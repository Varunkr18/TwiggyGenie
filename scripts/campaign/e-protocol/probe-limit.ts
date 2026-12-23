// Area E: follow-up probe for search limit clamping and punctuation/emoji-only queries (informational).
// Run: pnpm exec tsx scripts/campaign/e-protocol/probe-limit.ts
import { Mcp } from "../lib/client.ts";
const m = await Mcp.forProfile({ diet: "nonveg", allergens: [], city: "Bengaluru", budget: 500 });
for (const a of [{}, { limit: 0 }, { limit: -1 }, { limit: 1 }, { limit: 25 }, { limit: 26 }, { limit: 1e9 }, { limit: 2.5 }, { query: "🍕🍔" }, { query: "%" }, { query: "_" }, { query: "..." }, { query: "!!!" }, { query: "-" }, { query: "   " }, { query: "xyzzy" }, { query: "pa\u200Bneer" }, { query: "पनीर" }]) {
  const r = await m.call("search_restaurants", a as Record<string, unknown>);
  console.log(JSON.stringify(a).padEnd(24), r.ok ? `results=${r.out.results.length} hidden=${r.out.hidden_unsafe_count} notices=${(r.out.notices ?? []).join(" | ").slice(0, 110)}` : `${r.code} ${r.message.slice(0, 100)}`);
}
await m.close();
