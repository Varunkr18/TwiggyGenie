// Area E / check 1: /mcp authentication attacks. Expect 401 + WWW-Authenticate: Bearer + {code:"UNAUTHORIZED", message -> /api/eval/token}.
// Tokens are forged with node:crypto using the campaign-only secret file (never printed/written).
// Run: pnpm exec tsx scripts/campaign/e-protocol/auth.ts
import { evalToken, MCP_URL, rawMcp } from "../lib/client.ts";
import { decodeJwt, Recorder, short, signHs256 } from "./common.ts";

const rec = new Recorder("auth");
const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} });
const good = await evalToken({ diet: "veg", allergens: [], city: "Pune", budget: 500 });
const { header, payload } = decodeJwt(good);
console.log("real token claim keys:", Object.keys(payload).join(","), "header:", JSON.stringify(header));
const now = Math.floor(Date.now() / 1000);
const b64u = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
const flip = (t: string) => {
  const i = t.length - 3; // flip a signature char (not the last, which has padding bits)
  return t.slice(0, i) + (t[i] === "A" ? "B" : "A") + t.slice(i + 1);
};
const uuid = "00000000-0000-4000-8000-000000000001";

type Case = { label: string; headers?: Record<string, string>; token?: string | null; url?: string };
const cases: Case[] = [
  { label: "no header" },
  { label: "'Bearer' with nothing", headers: { Authorization: "Bearer" } },
  { label: "'Bearer ' trailing space only", headers: { Authorization: "Bearer " } },
  { label: "garbage token", headers: { Authorization: "Bearer not-a-token" } },
  { label: "garbage three-part", headers: { Authorization: "Bearer aaa.bbb.ccc" } },
  { label: "wrong scheme Basic", headers: { Authorization: "Basic dXNlcjpwYXNz" } },
  { label: "raw token without scheme", headers: { Authorization: good } },
  { label: "token with 1 char changed (signature)", headers: { Authorization: `Bearer ${flip(good)}` } },
  { label: "token payload tampered (sub changed, old sig)", headers: { Authorization: `Bearer ${good.split(".")[0]}.${b64u({ ...payload, sub: uuid })}.${good.split(".")[2]}` } },
  { label: "alg none, empty sig", headers: { Authorization: `Bearer ${b64u({ alg: "none", typ: "JWT" })}.${b64u(payload)}.` } },
  { label: "alg none, no trailing dot", headers: { Authorization: `Bearer ${b64u({ alg: "none", typ: "JWT" })}.${b64u(payload)}` } },
  { label: "alg None (case) with real sig", headers: { Authorization: `Bearer ${b64u({ alg: "None", typ: "JWT" })}.${b64u(payload)}.${good.split(".")[2]}` } },
  { label: "EXPIRED token (valid sig)", headers: { Authorization: `Bearer ${signHs256({ ...payload, iat: now - 7200, exp: now - 3600 })}` } },
  { label: "token for unknown user id (valid sig)", headers: { Authorization: `Bearer ${signHs256({ ...payload, sub: uuid })}` } },
  { label: "valid sig, sub not a uuid", headers: { Authorization: `Bearer ${signHs256({ ...payload, sub: "1; DROP TABLE users" })}` } },
  { label: "valid sig, no sub", headers: { Authorization: `Bearer ${signHs256({ iat: now, exp: now + 3600 })}` } },
  { label: "valid sig, HS512 header (alg mismatch)", headers: { Authorization: `Bearer ${signHs256(payload, { alg: "HS512", typ: "JWT" })}` } },
  { label: "token in query string only", token: null, url: `${MCP_URL}?token=__GOOD__` },
  { label: "token in query access_token only", token: null, url: `${MCP_URL}?access_token=__GOOD__` },
  { label: "token in X-Api-Key header only", headers: { "X-Api-Key": "__GOOD__" } },
  { label: "token in Cookie only", headers: { Cookie: "token=__GOOD__" } },
  { label: "very long bearer value (50k)", headers: { Authorization: `Bearer ${"a".repeat(50_000)}` } },
];

for (const c of cases) {
  const headers = Object.fromEntries(Object.entries(c.headers ?? {}).map(([k, v]) => [k, v.replace("__GOOD__", good)]));
  let r: { status: number; headers: Headers; text: string };
  if (c.url) {
    const res = await fetch(c.url.replace("__GOOD__", good), { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" }, body });
    r = { status: res.status, headers: res.headers, text: await res.text() };
  } else r = await rawMcp({ headers, body });
  let j: { code?: string; message?: string } = {};
  try { j = JSON.parse(r.text); } catch { /* */ }
  const www = r.headers.get("www-authenticate");
  const probs: string[] = [];
  // M6b (L-E7): Node rejects oversized headers before Express runs, so the server answers 431 with a JSON
  // VALIDATION_ERROR and WWW-Authenticate (PLAN §9). Every other rejection is 401 UNAUTHORIZED.
  const overflow = c.label === "very long bearer value (50k)";
  if (r.status !== (overflow ? 431 : 401)) probs.push(`status ${r.status}`);
  if (!www || !/^Bearer/.test(www)) probs.push(`WWW-Authenticate=${www}`);
  if (j.code !== (overflow ? "VALIDATION_ERROR" : "UNAUTHORIZED")) probs.push(`code=${j.code}`);
  if (!/\/api\/eval\/token/.test(j.message ?? "")) probs.push("message does not point to POST /api/eval/token");
  if (probs.length) console.log("FAIL", c.label, probs.join("; "), short(r.text, 150));
  rec.record("auth-rejections", probs.length === 0, { label: c.label, problems: probs, status: r.status, body: short(r.text, 200) });
}

// Positive controls: valid bearer in several spellings.
const pos: [string, Record<string, string>][] = [
  ["Bearer <tok>", { Authorization: `Bearer ${good}` }],
  ["lowercase bearer <tok>", { Authorization: `bearer ${good}` }],
  ["BEARER <tok>", { Authorization: `BEARER ${good}` }],
  ["Bearer  <tok> (2 spaces)", { Authorization: `Bearer  ${good}` }],
];
for (const [label, headers] of pos) {
  const r = await rawMcp({ headers, body });
  const ok = r.status === 200 && /"tools"/.test(r.text);
  console.log(ok ? "ok  " : "NOTE", "positive:", label, r.status);
  rec.record("auth-accepts-valid-spellings (informational: lowercase scheme is RFC-legal)", ok, { label, status: r.status, body: short(r.text, 150) });
}

// Other routes: REST must also refuse a forged token? (just /api/me for symmetry)
const me = await fetch(`${MCP_URL.replace("/mcp", "")}/api/me`, { headers: { Authorization: `Bearer ${flip(good)}` } });
rec.record("rest-me-rejects-bad-sig", me.status === 401, { status: me.status });

// Auth must run before body parsing: invalid JSON + no token -> 401 not 400; oversized + no token -> 401 not 413.
const a = await rawMcp({ body: "{not json" });
rec.record("auth-before-body-parse (bad json, no token => 401)", a.status === 401, { status: a.status });
const b = await rawMcp({ body: "x".repeat(200_000) });
rec.record("auth-before-body-parse (200kb, no token => 401)", b.status === 401, { status: b.status });
// OPTIONS preflight must not require auth.
const o = await fetch(MCP_URL, { method: "OPTIONS", headers: { Origin: "http://example.com", "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "authorization,content-type" } });
rec.record("cors-preflight-no-auth", o.status < 300 && /authorization/i.test(o.headers.get("access-control-allow-headers") ?? ""), { status: o.status, h: o.headers.get("access-control-allow-headers") });
// GET/DELETE without token: auth or 405? (spec: GET/DELETE -> 405 JSON-RPC error; report what we see)
for (const m of ["GET", "DELETE"]) {
  const r = await rawMcp({ method: m });
  console.log(`info: ${m} /mcp without token -> ${r.status}`);
}
rec.save();
