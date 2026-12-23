// Area E: informational probe: do search_restaurants outputs include user_context (PLAN §9 says they do)?
// Run: pnpm exec tsx scripts/campaign/e-protocol/probe-ctx.ts
import { Mcp } from "../lib/client.ts";
const m = await Mcp.forProfile({ diet: "veg", allergens: ["peanut"], city: "Pune", budget: 321 });
const r = await m.call("search_restaurants", { query: "paneer", limit: 1 });
console.log(r.ok ? `keys=${Object.keys(r.out)} user_context=${JSON.stringify(r.out.user_context)}` : r.code);
await m.close();
