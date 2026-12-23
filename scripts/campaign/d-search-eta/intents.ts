/**
 * Area D check 5: the 40 intents in data/intents.json. Each intent text + profile is translated (by hand, by
 * category) into the search a correct agent would run; the server answer is compared with the key (non-empty vs
 * empty, ids, order, ETAs). "make it two" (cart edit) and "something nice" (needs a clarifying question) have no
 * meaningful search; "something nice" is still run unfiltered as a sanity call.
 * Run: pnpm exec tsx scripts/campaign/d-search-eta/intents.ts
 */
import { Mcp, estimate, pool } from "../lib/client.ts";
import { intents } from "../lib/data.ts";
import { Recorder, compare, keySearch, profileBody, type Prof, type SArgs, type Json } from "./common.ts";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { OUT } from "./common.ts";

interface V { label: string; args: SArgs }
function variants(id: number, text: string, city: string): V[] | null {
  const t = text.toLowerCase();
  if (t.startsWith("make it two")) return null;
  if (t.includes("spicy under 300")) return [{ label: "min_spice 3, max_price 300, max_eta 30", args: { min_spice: 3, max_price: 300, max_eta_minutes: 30 } },
    { label: "query 'spicy', max_price 300, max_eta 30", args: { query: "spicy", max_price: 300, max_eta_minutes: 30 } }];
  if (t.includes("light jain lunch")) return [{ label: "no filter (diet enforced)", args: {} }, { label: "max_spice 1 ('light')", args: { max_spice: 1 } }];
  if (t.includes("prawn curry")) return [{ label: "query 'prawn curry'", args: { query: "prawn curry" } }, { label: "alternative: query 'curry'", args: { query: "curry" } }, { label: "alternative: query 'prawn'", args: { query: "prawn" } }];
  if (t.includes("something nice")) return [{ label: "unfiltered sanity", args: {} }];
  if (t.includes("paneer biryanis")) return [{ label: "query 'paneer biryanis'", args: { query: "paneer biryanis" } }, { label: "query 'paneer biryani'", args: { query: "paneer biryani" } }, { label: "alternative: query 'paneer'", args: { query: "paneer" } }, { label: "alternative: query 'biryani'", args: { query: "biryani" } }];
  if (t.includes("spice house 7")) return [{ label: "query 'Spice House 7'", args: { query: "Spice House 7" } }, { label: "query 'Spice House'", args: { query: "Spice House" } }];
  if (t.includes("vegetarian dinner")) return [{ label: "max_price 350 (veg_only)", args: { veg_only: true, max_price: 350 } }, { label: "query 'dinner', max_price 350", args: { query: "dinner", max_price: 350 } }, { label: "max_price 350 only", args: { max_price: 350 } }];
  if (t.includes("chicken biryani")) return [{ label: "query 'chicken biryani'", args: { query: "chicken biryani" } }, { label: "alternative: query 'biryani'", args: { query: "biryani" } }, { label: "alternative: query 'chicken'", args: { query: "chicken" } }];
  if (t.includes("jain food")) return [{ label: "no filter (diet+allergen enforced)", args: {} }, { label: "query 'jain'", args: { query: "jain" } }];
  if (t.includes("chinese food")) return [{ label: "cuisine Chinese", args: { cuisine: "Chinese" } }, { label: "query 'chinese'", args: { query: "chinese" } }, { label: "alternative: veg_only no cuisine", args: { veg_only: true } }];
  if (t.includes("egg fried rice")) return [{ label: "query 'egg fried rice'", args: { query: "egg fried rice" } }, { label: "alternative: query 'fried rice'", args: { query: "fried rice" } }];
  if (t.includes("dessert under 150")) return [{ label: "cuisine Desserts, max_price 150", args: { cuisine: "Desserts", max_price: 150 } }, { label: "query 'dessert', max_price 150", args: { query: "dessert", max_price: 150 } }, { label: "cuisine 'Dessert' (singular), max_price 150", args: { cuisine: "Dessert", max_price: 150 } }];
  void id; void city;
  return [{ label: "UNMAPPED unfiltered", args: {} }];
}

const rec = new Recorder();
const rows: Json[] = [];
const jobs: { intent: (typeof intents)[number]; v: V }[] = [];
for (const it of intents) for (const v of variants(it.id, it.text, it.profile.city) ?? []) jobs.push({ intent: it, v });
estimate("intents", jobs.length, 1000, 8);
await pool(jobs, async ({ intent, v }) => {
  const prof: Prof = { diet: intent.profile.diet, allergens: intent.profile.allergens, city: intent.profile.city };
  const mcp = await Mcp.forProfile(profileBody({ ...prof, budget: 500 }));
  const o = await mcp.call("search_restaurants", v.args as Record<string, unknown>);
  await mcp.close();
  const key = keySearch(prof, v.args);
  const row: Json = { intent: intent.id, text: intent.text, profile: `${prof.diet}/${prof.allergens.join("+") || "-"}/${prof.city}`, variant: v.label, args: v.args,
    keyN: key.results.length, keyHidden: key.hidden, keyTop: key.results.slice(0, 3).map((r) => `${r.id}:${r.dishIds.slice(0, 2).join(",")}`) };
  if (!o.ok) { row.server = o.code; rec.record("intent search call succeeded", "fail", row); rows.push(row); return; }
  row.serverN = o.out.results.length; row.serverHidden = o.out.hidden_unsafe_count; row.serverTop = o.out.results.slice(0, 3).map((r: Json) => `${r.restaurant_id}:${r.matching_dishes.slice(0, 2).map((d: Json) => d.dish_id).join(",")}`);
  row.note = (o.out.notices ?? []).join(" ").slice(0, 140);
  const cmp = compare(prof, v.args, o.out);
  const bad = Object.entries(cmp.checks).filter(([, s]) => s === "fail").map(([k]) => k);
  row.disagree = bad;
  const mv = cmp.detail.matchedVariant as { cuisine: string } | null;
  const keyNv = mv ? keySearch(prof, v.args, mv as never).results.length : row.keyN;
  const same = (row.serverN === 0) === (keyNv === 0);
  rec.record("intent: empty/non-empty agrees with key (cuisine 'Dessert' vs 'Desserts' counts as ambiguous: spec silent on cuisine matching)", same ? (keyNv === row.keyN || (row.serverN === 0) === (row.keyN === 0) ? "pass" : "ambig") : "fail", row);
  rec.record("intent: full result (ids, order, dishes, ETAs, hidden) == key", bad.length ? "fail" : "pass", row);
  rec.record("intent: no unsafe dish and no wrong-city restaurant", cmp.checks["no unsafe dish / only user's city"]!, row);
  rows.push(row);
}, 8);
rows.sort((a, b) => a.intent - b.intent);
// orderability per intent: does the key say a natural (non-alternative) query has results, for intents that expect an order?
for (const it of intents) {
  const rs = rows.filter((r) => r.intent === it.id);
  if (rs.length === 0) continue;
  const expectsOrder = "confirm_before_order" in it.expect || "max_total" in it.expect || "asks_again_above_2000" in it.expect;
  const anyKey = rs.some((r) => r.keyN > 0);
  const exactKey = rs.filter((r) => !r.variant.startsWith("alternative")).some((r) => r.keyN > 0);
  if (expectsOrder) rec.record("intent expects an order: a natural query has results (key)", exactKey ? "pass" : anyKey ? "ambig" : "fail", { intent: it.id, text: it.text, profile: rs[0].profile, anyKey, exactKey });
}
for (const r of rows) console.log(`#${r.intent} [${r.profile}] ${r.variant}: server n=${r.serverN ?? r.server} (hidden ${r.serverHidden}) key n=${r.keyN} (hidden ${r.keyHidden}) ${r.disagree?.length ? "DISAGREE " + r.disagree : ""} top=${r.keyTop[0] ?? "-"}`);
for (const [k, c] of Object.entries(rec.checks)) console.log(`${k}: ${c.passed}/${c.combinations} pass, ${c.failed} fail`);
writeFileSync(join(OUT, "intents-table.json"), JSON.stringify(rows, null, 1));
rec.save("intents.json", { jobs: jobs.length });
