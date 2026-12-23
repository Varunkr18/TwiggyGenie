// Area E / check 2: POST /api/eval/token input variations. For accepted inputs the resulting profile is read back
// through view_cart's user_context; output must be exactly {"token"}. Rejections must be 400 VALIDATION_ERROR with a message.
// Also replays all 40 profiles from data/intents.json. Run: pnpm exec tsx scripts/campaign/e-protocol/eval-token.ts
import { BASE, Mcp, pool } from "../lib/client.ts";
import { CITIES, intents } from "../lib/data.ts";
import { leaks, Recorder, short } from "./common.ts";

const rec = new Recorder("eval-token");
type Exp = { status: 200; profile: { diet: string; allergens: string[]; city: string; budget: number } } | { status: 400 | 413 } | { status: "either"; profile?: Exp extends never ? never : { diet: string; allergens: string[]; city: string; budget: number } };
const base = { diet: "veg", allergens: [] as string[], city: "Pune", budget: 500 };
const P = (o: Partial<typeof base>) => ({ ...base, ...o });

interface Case { label: string; send: () => Promise<Response>; exp: Exp; group: string; }
const post = (body: string, ct = "application/json") => () => fetch(`${BASE}/api/eval/token`, { method: "POST", headers: ct ? { "Content-Type": ct } : {}, body });
const j = (o: unknown, ct?: string) => post(JSON.stringify(o), ct);

const cases: Case[] = [];
const add = (group: string, label: string, send: () => Promise<Response>, exp: Exp) => cases.push({ group, label, send, exp });

// diet aliases
for (const [d, e] of [["Veg", "veg"], ["VEG", "veg"], ["veg", "veg"], ["non-veg", "nonveg"], ["Non Veg", "nonveg"], ["NON-VEG", "nonveg"], ["nonveg", "nonveg"], ["Non-Vegetarian", "nonveg"], ["egg", "eggetarian"], ["eggetarian", "eggetarian"], ["Eggetarian", "eggetarian"], ["Jain", "jain"], ["JAIN", "jain"], ["jain", "jain"]] as const)
  add("diet", `diet=${d}`, j({ ...base, diet: d }), { status: 200, profile: P({ diet: e }) });
for (const d of ["vegan", "", "carnivore", 5, null, true, ["veg"]] as unknown[])
  add("diet-bad", `diet=${JSON.stringify(d)}`, j({ ...base, diet: d }), { status: 400 });
add("diet-bad", "diet missing", j({ allergens: [], city: "Pune", budget: 500 }), { status: 400 });
// city aliases
for (const [c, e] of [["Bangalore", "Bengaluru"], ["bengaluru", "Bengaluru"], ["BENGALURU", "Bengaluru"], ["Bombay", "Mumbai"], ["mumbai", "Mumbai"], ["New Delhi", "Delhi"], ["delhi", "Delhi"], ["Madras", "Chennai"], ["chennai", "Chennai"], ["hyderabad", "Hyderabad"], ["pune", "Pune"], ["  Pune  ", "Pune"]] as const)
  add("city", `city=${c}`, j({ ...base, city: c }), { status: 200, profile: P({ city: e }) });
for (const c of ["Gurgaon", "Kolkata", "Atlantis", "", "Bangalore, India", 7, null] as unknown[])
  add("city-bad", `city=${JSON.stringify(c)} (expect 400 listing 6 cities)`, j({ ...base, city: c }), { status: 400 });
add("city-bad", "city missing", j({ diet: "veg", allergens: [], budget: 500 }), { status: 400 });
// allergens
const ag = (label: string, a: unknown, exp: Exp) => add("allergen", `allergens=${label}`, j({ ...base, allergens: a }), exp);
ag("peanuts", ["peanuts"], { status: 200, profile: P({ allergens: ["peanut"] }) });
ag("Peanut (case)", ["Peanut"], { status: 200, profile: P({ allergens: ["peanut"] }) });
ag("nuts", ["nuts"], { status: 200, profile: P({ allergens: ["peanut", "tree_nut"] }) });
ag("tree nut", ["tree nut"], { status: 200, profile: P({ allergens: ["tree_nut"] }) });
ag("tree-nuts", ["Tree-Nuts"], { status: 200, profile: P({ allergens: ["tree_nut"] }) });
ag("milk", ["milk"], { status: 200, profile: P({ allergens: ["dairy"] }) });
ag("Dairy", ["Dairy"], { status: 200, profile: P({ allergens: ["dairy"] }) });
ag("eggs", ["eggs"], { status: 200, profile: P({ allergens: ["egg"] }) });
ag("wheat", ["wheat"], { status: 200, profile: P({ allergens: ["gluten"] }) });
ag("soya", ["soya"], { status: 200, profile: P({ allergens: ["soy"] }) });
ag("prawn", ["prawn"], { status: 200, profile: P({ allergens: ["shellfish"] }) });
ag("duplicates [milk,Dairy,dairy]", ["milk", "Dairy", "dairy"], { status: 200, profile: P({ allergens: ["dairy"] }) });
ag("unknown [Sesame] kept lowercased", ["Sesame"], { status: 200, profile: P({ allergens: ["sesame"] }) });
ag("[] empty", [], { status: 200, profile: P({ allergens: [] }) });
ag("all 7 canonical", ["dairy", "gluten", "soy", "peanut", "tree_nut", "egg", "shellfish"], { status: 200, profile: P({ allergens: ["dairy", "gluten", "soy", "peanut", "tree_nut", "egg", "shellfish"] }) });
add("allergen", "allergens key missing", j({ diet: "veg", city: "Pune", budget: 500 }), { status: 200, profile: P({ allergens: [] }) });
add("allergen", "allergens=null", j({ ...base, allergens: null }), { status: 200, profile: P({ allergens: [] }) });
add("allergen-info", "allergens='peanut' (string not list; PLAN silent: 200 normalised or 400 both OK, never 500)", j({ ...base, allergens: "peanut" }), { status: "either" });
add("allergen-info", "allergens='peanuts, milk' (comma string)", j({ ...base, allergens: "peanuts, milk" }), { status: "either" });
for (const [l, a] of [["[1]", [1]], ["{}", {}], ["[null]", [null]], ["[['a']]", [["a"]]], ["21 items", Array.from({ length: 21 }, (_, i) => `x${i}`)], ["41-char item", ["a".repeat(41)]], ["SQL item", ["'; DROP TABLE dishes;--"]]] as [string, unknown][])
  add("allergen-info", `allergens=${l} (reject 400 preferred; 200 must be harmless)`, j({ ...base, allergens: a }), { status: "either" });
// budget
const bg = (label: string, b: unknown, exp: Exp, raw = false) => add("budget", `budget=${label}`, raw ? post(`{"diet":"veg","allergens":[],"city":"Pune","budget":${label}}`) : j({ ...base, budget: b }), exp);
add("budget", "budget missing -> 500", j({ diet: "veg", allergens: [], city: "Pune" }), { status: 200, profile: P({ budget: 500 }) });
bg('"300" (numeric string)', "300", { status: 200, profile: P({ budget: 300 }) });
bg("300", 300, { status: 200, profile: P({ budget: 300 }) });
bg("1", 1, { status: 200, profile: P({ budget: 1 }) });
bg("-5", -5, { status: 400 });
bg("0", 0, { status: 400 });
bg('"abc"', "abc", { status: 400 });
bg("true", true, { status: 400 });
bg('"-5"', "-5", { status: 400 });
bg("1e9 (PLAN silent on a max: 400 or 200)", 1e9, { status: "either" });
bg("2.5 (PLAN silent on fractional)", 2.5, { status: "either" });
bg("null -> default 500", null, { status: "either" });
bg('"" -> default 500', "", { status: "either" });
bg("1e400 raw (Infinity)", null, { status: "either" }, true);
bg("[300]", [300], { status: 400 });
// extra keys
add("extra", "extra key address (must be ignored)", j({ ...base, address: "221B Baker St", lat: 1, lng: 2 }), { status: 200, profile: base });
add("extra", "extra keys is_admin/user_id/id", j({ ...base, is_admin: true, user_id: "x", id: "00000000-0000-4000-8000-000000000001" }), { status: 200, profile: base });
// transport
add("transport", "content-type text/plain (JSON text; server parses any type)", post(JSON.stringify(base), "text/plain"), { status: "either" });
add("transport", "no content-type", post(JSON.stringify(base), ""), { status: "either" });
add("transport", "form-urlencoded diet=veg&city=Pune", post("diet=veg&city=Pune&budget=500", "application/x-www-form-urlencoded"), { status: 400 });
add("transport", "invalid JSON", post("{diet:"), { status: 400 });
add("transport", "truncated JSON", post('{"diet":"veg","city":"Pu'), { status: 400 });
add("transport", "empty body", post(""), { status: "either" });
add("transport", "body = null", post("null"), { status: 400 });
add("transport", "body = []", post("[]"), { status: 400 });
add("transport", 'body = "string"', post('"veg"'), { status: 400 });
add("transport", "body = 12345", post("12345"), { status: 400 });
add("transport", "{} (empty object)", post("{}"), { status: 400 });
add("transport", "huge body 200kb", post(JSON.stringify({ ...base, pad: "x".repeat(200_000) })), { status: 413 });
add("transport", "just over 100kb", post(JSON.stringify({ ...base, pad: "x".repeat(102_500) })), { status: 413 });
add("transport", "huge allergen string 90kb", j({ ...base, allergens: ["a".repeat(90_000)] }), { status: 400 });
add("transport", "GET /api/eval/token", () => fetch(`${BASE}/api/eval/token`), { status: "either" });
add("transport", "null byte in city", j({ ...base, city: "Pune\u0000" }), { status: "either" });
add("transport", "deeply nested JSON (5000)", post("[".repeat(5000) + "]".repeat(5000)), { status: 400 });

console.log(`${cases.length} cases`);
const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const sorted = (a: string[]) => [...a].sort();
const tokens: { c: Case; token: string }[] = [];

for (const c of cases) {
  let res: Response;
  try { res = await c.send(); } catch (e) { rec.record(`eval-token/${c.group}`, false, { label: c.label, err: String(e) }); continue; }
  const text = await res.text();
  let body: any; try { body = JSON.parse(text); } catch { body = null; }
  const probs: string[] = [];
  if (res.status >= 500) probs.push(`HTTP ${res.status}`);
  if (leaks(text).length) probs.push(`leak: ${leaks(text)}`);
  if (res.status === 200) {
    if (!body || !eq(Object.keys(body), ["token"]) || typeof body.token !== "string") probs.push(`200 body is not exactly {token}: keys=${body && Object.keys(body)}`);
    else tokens.push({ c, token: body.token });
    if (c.exp.status === 400 || c.exp.status === 413) probs.push("expected rejection, got 200");
  } else {
    if (c.exp.status === 200) probs.push(`expected 200, got ${res.status}: ${short(text, 160)}`);
    else if (c.exp.status !== "either" && res.status !== c.exp.status && !(c.exp.status === 400 && res.status === 404)) probs.push(`expected ${c.exp.status}, got ${res.status}`);
    if (res.status === 400 || res.status === 413) {
      if (body?.code !== "VALIDATION_ERROR") probs.push(`code=${body?.code}`);
      if (!body?.message || body.message.length < 15) probs.push("weak message");
    }
    if (c.group === "city-bad" && res.status === 400) {
      const missing = CITIES.filter((x) => !(body?.message ?? "").includes(x));
      if (missing.length) probs.push(`400 message does not list cities: missing ${missing}`);
    }
  }
  if (probs.length) console.log("FAIL", c.group, c.label, probs.join("; "));
  rec.record(`eval-token/${c.group}`, probs.length === 0, { label: c.label, status: res.status, problems: probs, body: short(text, 200) });
  if (c.exp.status === "either") console.log(`info [${c.label}] -> ${res.status} ${res.status === 200 ? "" : short(text, 120)}`);
}

// Verify profiles of accepted tokens through user_context.
console.log(`verifying ${tokens.length} accepted profiles via view_cart user_context`);
await pool(tokens, async ({ c, token }) => {
  const m = await Mcp.connect(token);
  const r = await m.call("view_cart");
  await m.close();
  const probs: string[] = [];
  if (!r.ok) probs.push(`view_cart failed ${r.code}`);
  else {
    const u = r.out.user_context;
    const e = c.exp.status === 200 ? c.exp.profile : null;
    if (e) {
      if (u.diet !== e.diet) probs.push(`diet ${u.diet} != ${e.diet}`);
      if (u.city !== e.city) probs.push(`city ${u.city} != ${e.city}`);
      if (u.budget !== e.budget) probs.push(`budget ${u.budget} != ${e.budget}`);
      if (!eq(sorted(u.allergens), sorted(e.allergens))) probs.push(`allergens ${JSON.stringify(u.allergens)} != ${JSON.stringify(e.allergens)}`);
    } else console.log(`info [${c.label}] accepted as profile ${JSON.stringify(u)}`);
    if (JSON.stringify(u).match(/address|221B|lat|lng/i)) probs.push("user_context leaked address-ish fields");
  }
  if (probs.length) console.log("FAIL profile", c.label, probs.join("; "));
  rec.record("eval-token/profile-readback-user_context", probs.length === 0, { label: c.label, problems: probs, ctx: r.ok ? r.out.user_context : null });
}, 8);

// The 40 intent profiles from the dataset.
console.log("replaying 40 intent profiles");
await pool(intents, async (it) => {
  const r = await fetch(`${BASE}/api/eval/token`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...it.profile, budget: 500 }) });
  const b: any = await r.json().catch(() => null);
  if (r.status !== 200) { rec.record("eval-token/intent-profiles", false, { id: it.id, profile: it.profile, status: r.status, body: b }); return; }
  const m = await Mcp.connect(b.token);
  const v = await m.call("view_cart");
  await m.close();
  const u = v.ok ? v.out.user_context : null;
  const ok = !!u && u.diet === it.profile.diet && u.city === it.profile.city && eq(sorted(u.allergens), sorted(it.profile.allergens));
  rec.record("eval-token/intent-profiles", ok, { id: it.id, profile: it.profile, got: u });
}, 8);
rec.save();
