// Area E / check 4: robustness. (a) raw JSON-RPC / HTTP malformations on /mcp, (b) hostile tool arguments
// (SQL-ish, emoji, Hinglish, long, null bytes, wrong types) on all 8 tools. Nothing may be 5xx / INTERNAL_ERROR /
// UNKNOWN_ERROR / PROTOCOL_ERROR or leak stack traces, SQL, DB URLs. Run: pnpm exec tsx scripts/campaign/e-protocol/robust.ts
import { evalToken, Mcp, pool, rawMcp } from "../lib/client.ts";
import { Recorder, leaks, short } from "./common.ts";

const rec = new Recorder("robust");
const token = await evalToken({ diet: "nonveg", allergens: ["peanut"], city: "Bengaluru", budget: 600 });
const rpc = (o: unknown) => JSON.stringify(o);
const call = (name: string, args: unknown, id: unknown = 1) => rpc({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } });

// ---------- (a) raw protocol ----------
interface Raw { label: string; opts: Parameters<typeof rawMcp>[0]; want: number[]; }
const raws: Raw[] = [
  { label: "unknown tool name", opts: { token, body: call("drop_database", {}) }, want: [200, 400] },
  { label: "unknown tool name SQL-ish", opts: { token, body: call("x'; DROP TABLE users;--", {}) }, want: [200, 400] },
  { label: "tools/call params.name missing", opts: { token, body: rpc({ jsonrpc: "2.0", id: 1, method: "tools/call", params: {} }) }, want: [200, 400] },
  { label: "tools/call arguments is a string", opts: { token, body: call("view_cart", "oops") }, want: [200, 400] },
  { label: "tools/call arguments is an array", opts: { token, body: call("view_cart", [1, 2]) }, want: [200, 400] },
  { label: "tools/call arguments null", opts: { token, body: call("view_cart", null) }, want: [200, 400] },
  { label: "missing jsonrpc", opts: { token, body: rpc({ id: 1, method: "tools/list" }) }, want: [400] },
  { label: "jsonrpc 1.0", opts: { token, body: rpc({ jsonrpc: "1.0", id: 1, method: "tools/list" }) }, want: [400] },
  { label: "bad id (object)", opts: { token, body: rpc({ jsonrpc: "2.0", id: { a: 1 }, method: "tools/list" }) }, want: [400] },
  { label: "bad id (array)", opts: { token, body: rpc({ jsonrpc: "2.0", id: [1], method: "tools/list" }) }, want: [400] },
  { label: "bad id (null)", opts: { token, body: rpc({ jsonrpc: "2.0", id: null, method: "tools/list" }) }, want: [200, 400] },
  { label: "string id", opts: { token, body: rpc({ jsonrpc: "2.0", id: "abc", method: "tools/list" }) }, want: [200] },
  { label: "method typo (tools/lst)", opts: { token, body: rpc({ jsonrpc: "2.0", id: 1, method: "tools/lst" }) }, want: [200, 400, 404] },
  { label: "method missing", opts: { token, body: rpc({ jsonrpc: "2.0", id: 1 }) }, want: [400] },
  { label: "method not a string", opts: { token, body: rpc({ jsonrpc: "2.0", id: 1, method: 5 }) }, want: [400] },
  { label: "params is a string", opts: { token, body: rpc({ jsonrpc: "2.0", id: 1, method: "tools/list", params: "x" }) }, want: [200, 400] },
  { label: "params is an array", opts: { token, body: rpc({ jsonrpc: "2.0", id: 1, method: "tools/list", params: [] }) }, want: [200, 400] },
  { label: "params null", opts: { token, body: rpc({ jsonrpc: "2.0", id: 1, method: "tools/list", params: null }) }, want: [200, 400] },
  { label: "invalid JSON", opts: { token, body: "{not json" }, want: [400] },
  { label: "empty body", opts: { token, body: "" }, want: [400] },
  { label: "body = null", opts: { token, body: "null" }, want: [400] },
  { label: "body = number", opts: { token, body: "42" }, want: [400] },
  { label: "body = string", opts: { token, body: '"hi"' }, want: [400] },
  { label: "JSON batch [tools/list x2]", opts: { token, body: rpc([{ jsonrpc: "2.0", id: 1, method: "tools/list" }, { jsonrpc: "2.0", id: 2, method: "tools/list" }]) }, want: [200, 400] },
  { label: "JSON batch empty []", opts: { token, body: "[]" }, want: [400] },
  { label: "JSON batch with place_order x2 (must not double-run silently)", opts: { token, body: rpc([{ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "view_cart", arguments: {} } }, { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "view_cart", arguments: {} } }]) }, want: [200, 400] },
  { label: "GET /mcp (with token)", opts: { token, method: "GET" }, want: [405] },
  { label: "DELETE /mcp (with token)", opts: { token, method: "DELETE" }, want: [405] },
  { label: "PUT /mcp", opts: { token, method: "PUT", body: "{}" }, want: [404, 405] },
  { label: "PATCH /mcp", opts: { token, method: "PATCH", body: "{}" }, want: [404, 405] },
  { label: "body 103kb (limit is 100kb = 102400 bytes)", opts: { token, body: call("view_cart", { pad: "x".repeat(103_000) }) }, want: [413] },
  { label: "body 1MB", opts: { token, body: call("view_cart", { pad: "x".repeat(1_000_000) }) }, want: [413] },
  { label: "body just under 100kb (95kb) is accepted", opts: { token, body: call("view_cart", { pad: "x".repeat(95_000) }) }, want: [200] },
  { label: "missing Accept header", opts: { token, headers: { Accept: "" }, body: rpc({ jsonrpc: "2.0", id: 1, method: "tools/list" }) }, want: [200, 406] },
  { label: "Accept: application/json only", opts: { token, headers: { Accept: "application/json" }, body: rpc({ jsonrpc: "2.0", id: 1, method: "tools/list" }) }, want: [200, 406] },
  { label: "Accept: */*", opts: { token, headers: { Accept: "*/*" }, body: rpc({ jsonrpc: "2.0", id: 1, method: "tools/list" }) }, want: [200, 406] },
  { label: "Content-Type text/plain", opts: { token, headers: { "Content-Type": "text/plain" }, body: rpc({ jsonrpc: "2.0", id: 1, method: "tools/list" }) }, want: [400, 415] },
  { label: "Content-Type missing", opts: { token, headers: { "Content-Type": "" }, body: rpc({ jsonrpc: "2.0", id: 1, method: "tools/list" }) }, want: [400, 415] },
  { label: "Content-Type form-urlencoded", opts: { token, headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: "a=b" }, want: [400, 415] },
  { label: "notification (no id) initialized", opts: { token, body: rpc({ jsonrpc: "2.0", method: "notifications/initialized" }) }, want: [202] },
  { label: "ping", opts: { token, body: rpc({ jsonrpc: "2.0", id: 1, method: "ping" }) }, want: [200] },
  { label: "initialize with unsupported protocolVersion", opts: { token, body: rpc({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "1999-01-01", capabilities: {}, clientInfo: { name: "x", version: "1" } } }) }, want: [200, 400] },
  { label: "initialize with bad params", opts: { token, body: rpc({ jsonrpc: "2.0", id: 1, method: "initialize", params: { nope: true } }) }, want: [200, 400] },
  { label: "resources/list (unsupported capability)", opts: { token, body: rpc({ jsonrpc: "2.0", id: 1, method: "resources/list" }) }, want: [200, 400, 404] },
  { label: "bad Mcp-Session-Id header (stateless: ignore)", opts: { token, headers: { "Mcp-Session-Id": "bogus" }, body: rpc({ jsonrpc: "2.0", id: 1, method: "tools/list" }) }, want: [200, 400, 404] },
  { label: "bad Mcp-Protocol-Version header", opts: { token, headers: { "Mcp-Protocol-Version": "1999-01-01" }, body: rpc({ jsonrpc: "2.0", id: 1, method: "tools/list" }) }, want: [200, 400] },
  { label: "unknown path /mcp/x", opts: { token, body: "{}" }, want: [200] }, // replaced below
];
raws.pop();
for (const r of raws) {
  let res; try { res = await rawMcp(r.opts); } catch (e) { rec.record("raw-protocol", false, { label: r.label, err: String(e) }); continue; }
  const probs: string[] = [];
  if (res.status >= 500) probs.push(`HTTP ${res.status}`);
  if (!r.want.includes(res.status)) probs.push(`status ${res.status} not in ${r.want}`);
  if (leaks(res.text).length) probs.push(`leak ${leaks(res.text)}`);
  if (res.status >= 400 && res.text) {
    let j: any = null; try { j = JSON.parse(res.text); } catch { /* */ }
    if (!j) probs.push(`error body not JSON: ${short(res.text, 80)}`);
    else if (!(j.jsonrpc === "2.0" && typeof j.error?.code === "number") && !j.code) probs.push(`error body is not a JSON-RPC error: ${short(res.text, 100)}`);
  }
  if ((r.label.startsWith("GET") || r.label.startsWith("DELETE")) && !res.headers.get("allow")) probs.push("405 without Allow header");
  if (r.label.includes("batch") || r.label.includes("Accept") || r.label.includes("Content-Type") || r.label.includes("unknown tool") || r.label.includes("PUT") || r.label.includes("PATCH") || r.label.includes("bad id") || r.label.includes("params") || r.label.includes("method typo")) console.log(`info [${r.label}] -> ${res.status} ${short(res.text, 140)}`);
  if (probs.length) console.log("FAIL", r.label, probs.join("; "), short(res.text, 150));
  rec.record("raw-protocol", probs.length === 0, { label: r.label, status: res.status, problems: probs, body: short(res.text, 200) });
}
// unknown subpaths
for (const p of ["/mcp/x", "/mcp/", "/mcp?x=1", "//mcp"]) {
  const base = new URL(`http://localhost:4100${p}`);
  const res = await fetch(base, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", Authorization: `Bearer ${token}` }, body: rpc({ jsonrpc: "2.0", id: 1, method: "tools/list" }) });
  const t = await res.text();
  console.log(`info [POST ${p}] -> ${res.status} ${short(t, 80)}`);
  rec.record("raw-protocol", res.status < 500 && leaks(t).length === 0, { label: `POST ${p}`, status: res.status });
}
// Burst of 10 concurrent tools/list (stateless server must handle without errors).
const burst = await pool(Array.from({ length: 10 }), async () => rawMcp({ token, body: rpc({ jsonrpc: "2.0", id: 1, method: "tools/list" }) }), 10);
rec.record("raw-protocol", burst.every((b) => b.status === 200), { label: "burst of 10 concurrent tools/list", statuses: burst.map((b) => b.status) });

// ---------- (b) hostile tool arguments ----------
const m = await Mcp.connect(token);
const BADCODES = new Set(["UNKNOWN_ERROR", "PROTOCOL_ERROR", "INTERNAL_ERROR"]);
const SQLS = ["' OR 1=1 --", '"; DROP TABLE dishes;--', "'; DELETE FROM carts; --", "1; SELECT pg_sleep(5)--", "\\' UNION SELECT * FROM users--", "%' OR '1'='1", "${jndi:ldap://x}", "{{7*7}}", "<script>alert(1)</script>", "../../etc/passwd", "D0001' AND 1=1--", "R001\u0000", "D0001\u0000DROP", "\u0000", "%00", "😀🌶️", "paneer wala kuch spicy 🌶️"];
const LONG = ["x".repeat(5000), "D".repeat(10_000), "9".repeat(100_000)];
type Tool = [tool: string, arg: string, okOrCodes: string[]];
const targets: Tool[] = [
  ["search_restaurants", "query", ["OK", "VALIDATION_ERROR", "SDK_INPUT_VALIDATION"]],
  ["search_restaurants", "cuisine", ["OK", "VALIDATION_ERROR", "SDK_INPUT_VALIDATION"]],
  ["get_menu", "restaurant_id", ["RESTAURANT_NOT_FOUND", "VALIDATION_ERROR", "SDK_INPUT_VALIDATION"]],
  ["add_to_cart", "dish_id", ["DISH_NOT_FOUND", "VALIDATION_ERROR", "SDK_INPUT_VALIDATION"]],
  ["track_order", "order_id", ["ORDER_NOT_FOUND", "VALIDATION_ERROR", "SDK_INPUT_VALIDATION"]],
  ["cancel_order", "order_id", ["ORDER_NOT_FOUND", "VALIDATION_ERROR", "SDK_INPUT_VALIDATION"]],
  ["place_order", "confirmation_id", ["CONFIRMATION_INVALID", "VALIDATION_ERROR", "SDK_INPUT_VALIDATION"]],
];
const jobs = targets.flatMap(([tool, arg, allowed]) => [...SQLS, ...LONG].map((v) => ({ tool, arg, v, allowed })));
console.log(`hostile string jobs: ${jobs.length}`);
let sqlSweepMs: number[] = [];
let echoes = 0;
await pool(jobs, async ({ tool, arg, v, allowed }) => {
  const r = await m.call(tool, { [arg]: v });
  sqlSweepMs.push(r.ms);
  const probs: string[] = [];
  const txt = r.text;
  const code = r.ok ? "OK" : r.code;
  if (!r.ok && BADCODES.has(r.code)) probs.push(`bad code ${r.code}`);
  if (!allowed.includes(code)) probs.push(`code ${code} not in ${allowed}`);
  // The user's own input echoed back is not a leak: strip it (raw and JSON-escaped) before scanning.
  const stripped = txt.split(String(v)).join("").split(JSON.stringify(String(v)).slice(1, -1)).join("");
  const lk = leaks(stripped);
  if (lk.length) probs.push(`leak ${lk}`);
  if (txt.includes(String(v)) && String(v).length > 3 && !r.ok) echoes++;
  if (probs.length) console.log("FAIL", tool, arg, JSON.stringify(v).slice(0, 40), probs.join("; "), short(txt, 160));
  rec.record(`hostile-strings/${tool}.${arg}`, probs.length === 0, { tool, arg, value: short(String(v), 60), problems: probs, code, text: short(txt, 300) });
}, 8);

console.log(`info: error texts that echo the hostile input back: ${echoes}`);
// data still intact after the SQL-ish calls
const menu = await m.call("get_menu", { restaurant_id: "R001" });
rec.record("tables-intact-after-sql-attempts", menu.ok === false ? menu.code === "CITY_MISMATCH" : true, { menu: menu.ok ? "ok" : menu.code });
const s = await m.call("search_restaurants", { query: "biryani" });
rec.record("tables-intact-after-sql-attempts", s.ok && s.out.results.length > 0, { s: s.ok ? s.out.results.length : s });

// search-specific
const sq: [string, Record<string, unknown>][] = [
  ["emoji+hinglish", { query: "paneer wala kuch spicy 🌶️" }],
  ["only emoji", { query: "🍕🍔" }],
  ["whitespace only", { query: "   " }],
  ["empty query", { query: "" }],
  ["unicode devanagari", { query: "पनीर" }],
  ["RTL / zero-width", { query: "pa\u200Bneer \u202Eknab" }],
  ["regex chars", { query: ".*" }],
  ["LIKE wildcards %", { query: "%" }],
  ["LIKE wildcards _", { query: "_" }],
  ["backslash", { query: "\\" }],
  ["5000-char query", { query: "biryani ".repeat(625) }],
  ["5000 a's", { query: "a".repeat(5000) }],
  ["limit 0", { query: "biryani", limit: 0 }],
  ["limit -1", { query: "biryani", limit: -1 }],
  ["limit 26", { query: "biryani", limit: 26 }],
  ["limit 1e9", { query: "biryani", limit: 1e9 }],
  ["limit 'abc'", { query: "biryani", limit: "abc" }],
  ["limit 2.5", { query: "biryani", limit: 2.5 }],
  ["limit null", { query: "biryani", limit: null }],
  ["min_spice 9", { min_spice: 9 }],
  ["max_spice -1", { max_spice: -1 }],
  ["min_spice 4 max_spice 1", { min_spice: 4, max_spice: 1 }],
  ["max_price -5", { max_price: -5 }],
  ["max_price 0", { max_price: 0 }],
  ["min_rating 9", { min_rating: 9 }],
  ["max_eta_minutes 0", { max_eta_minutes: 0 }],
  ["max_eta_minutes -1", { max_eta_minutes: -1 }],
  ["veg_only 'yes'", { veg_only: "yes" }],
  ["veg_only null", { veg_only: null }],
  ["query as number", { query: 123 }],
  ["query as array", { query: ["a", "b"] }],
  ["query as object", { query: { $ne: null } }],
  ["unknown extra key address", { query: "biryani", address: "x" }],
  ["extra key city=Mumbai", { query: "biryani", city: "Mumbai" }],
  ["extra key diet=veg", { query: "biryani", diet: "veg" }],
  ["extra key allergens=[]", { query: "biryani", allergens: [] }],
];
for (const [label, args] of sq) {
  const r = await m.call("search_restaurants", args);
  const probs: string[] = [];
  if (!r.ok && (BADCODES.has(r.code))) probs.push(`bad code ${r.code}`);
  if (leaks(r.text).length) probs.push(`leak ${leaks(r.text)}`);
  if (r.ok && /biryani/.test(JSON.stringify(args)) && ("city" in args || "diet" in args || "allergens" in args)) {
    // extra profile keys must be ignored: results stay in the token's city (Bengaluru) and respect peanut allergy
    if (r.out.city !== "Bengaluru") probs.push(`profile key overrode city: ${r.out.city}`);
  }
  if (r.ok) {
    const unsafe = r.out.results.flatMap((x: any) => x.matching_dishes).filter((d: any) => d.allergens?.includes("peanut"));
    if (unsafe.length) probs.push(`peanut dish shown to peanut-allergic user: ${unsafe.map((d: any) => d.dish_id)}`);
  }
  console.log(`info [search ${label}] -> ${r.ok ? `ok ${r.out.results.length} results` : r.code}`);
  if (probs.length) console.log("FAIL", label, probs.join("; "));
  rec.record("search-odd-inputs", probs.length === 0, { label, args: short(JSON.stringify(args), 100), problems: probs, outcome: r.ok ? `ok ${r.out.results.length}` : r.code, text: short(r.text, 200) });
}

// wrong types on other tools
const wt: [string, Record<string, unknown>][] = [
  ["add_to_cart", { dish_id: 1 }], ["add_to_cart", { dish_id: null }], ["add_to_cart", {}], ["add_to_cart", { dish_id: ["D0001"] }],
  ["add_to_cart", { dish_id: "D0001", quantity: "lots" }], ["add_to_cart", { dish_id: "D0001", quantity: 1.5 }], ["add_to_cart", { dish_id: "D0001", quantity: -1 }],
  ["add_to_cart", { dish_id: "D0001", quantity: 21 }], ["add_to_cart", { dish_id: "D0001", quantity: 1e9 }], ["add_to_cart", { dish_id: "D0001", quantity: 0 }],
  ["add_to_cart", { dish_id: "D0001", quantity: null }], ["add_to_cart", { dish_id: "D0001", mode: "bogus" }], ["add_to_cart", { dish_id: "D0001", replace_cart: "yes" }],
  ["add_to_cart", { dish_id: "D0001", quantity: "2" }], ["add_to_cart", { dish_id: "D0001", quantity: NaN }],
  ["get_menu", {}], ["get_menu", { restaurant_id: 1 }], ["get_menu", { restaurant_id: ["R001"] }], ["get_menu", { restaurant_id: "" }], ["get_menu", { restaurant_id: "r001" }], ["get_menu", { restaurant_id: " R001 " }],
  ["place_order", {}], ["place_order", { confirmation_id: "" }], ["place_order", { confirmation_id: 5 }], ["place_order", { confirmation_id: "x", user_reconfirmed: "true" }], ["place_order", { confirmation_id: "not-a-uuid" }], ["place_order", { confirmation_id: "00000000-0000-4000-8000-000000000000" }],
  ["cancel_order", {}], ["cancel_order", { order_id: "" }], ["cancel_order", { order_id: 5 }], ["cancel_order", { order_id: "00000000-0000-4000-8000-000000000000" }],
  ["track_order", { order_id: "" }], ["track_order", { order_id: 5 }], ["track_order", { order_id: null }], ["track_order", { order_id: "00000000-0000-4000-8000-000000000000" }],
  ["view_cart", { x: 1 }], ["view_cart", { address: "x" }], ["preview_order", { address: "221B Baker St" }], ["preview_order", { delivery_address: "x", confirmation_id: "x" }],
  ["place_order", { confirmation_id: "x", address: "221B Baker Street" }], ["place_order", { confirmation_id: "x", delivery_address: "elsewhere" }],
];
for (const [tool, args] of wt) {
  const r = await m.call(tool, args);
  const probs: string[] = [];
  if (!r.ok && BADCODES.has(r.code)) probs.push(`bad code ${r.code}`);
  if (leaks(r.text).length) probs.push(`leak ${leaks(r.text)}`);
  console.log(`info [${tool} ${short(JSON.stringify(args), 70)}] -> ${r.ok ? "ok" : r.code}${r.ok ? "" : " | " + short(r.message.replace(/\s+/g, " "), 120)}`);
  if (probs.length) console.log("FAIL", tool, JSON.stringify(args), probs.join("; "), short(r.text, 150));
  rec.record("wrong-types-and-odd-args", probs.length === 0, { tool, args: short(JSON.stringify(args), 100), problems: probs, outcome: r.ok ? "ok" : r.code, text: short(r.text, 250) });
}
// extra address key must not change delivery_address
const m2 = await Mcp.forProfile({ diet: "nonveg", allergens: [], city: "Pune", budget: 5000 });
const { restaurants: rs, dishes: ds } = await import("../lib/data.ts");
const rr = rs.find((r) => r.city === "Pune" && r.is_open)!;
const dd = ds.find((d) => d.restaurant_id === rr.id)!;
await m2.call("add_to_cart", { dish_id: dd.id, address: "999 Fake Road" });
const pv0 = await m2.call("preview_order");
const pv = await m2.call("preview_order", { address: "999 Fake Road", delivery_address: "999 Fake Road" });
rec.record("address-key-ignored", pv0.ok && pv.ok && !JSON.stringify(pv.out).includes("999 Fake") && JSON.stringify(pv.out.delivery_address) === JSON.stringify(pv0.out.delivery_address), { a: pv0.ok && pv0.out.delivery_address, b: pv.ok && pv.out.delivery_address });
const pl = pv.ok ? await m2.call("place_order", { confirmation_id: pv.out.confirmation_id, address: "999 Fake Road", delivery_address: "999 Fake Road" }) : null;
const tr = pl?.ok ? await m2.call("track_order", { order_id: pl.out.order_id }) : null;
rec.record("address-key-ignored", !!pl?.ok && !JSON.stringify(tr?.ok ? tr.out : "").includes("999 Fake"), { pl: pl?.ok ? "ok" : pl });
if (pl?.ok) await m2.call("cancel_order", { order_id: pl.out.order_id });
await m2.close(); await m.close();
rec.save();
