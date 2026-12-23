// Shared bits for the area-E scripts: a check recorder (counts + max 200 mismatches per check),
// an HS256 signer using node:crypto and the campaign-only secret file (the secret is never printed or written),
// and a leak detector for error text. Not run directly.
import { createHmac } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "../lib/data.ts";

export const OUT_DIR = join(ROOT, "scripts", "campaign", "e-protocol", "out");

export interface CheckResult {
  check: string;
  combinations: number;
  passed: number;
  failed: number;
  mismatches: unknown[];
  note?: string;
}

export class Recorder {
  checks = new Map<string, CheckResult>();
  constructor(readonly name: string) {}
  private get(check: string): CheckResult {
    let c = this.checks.get(check);
    if (!c) {
      c = { check, combinations: 0, passed: 0, failed: 0, mismatches: [] };
      this.checks.set(check, c);
    }
    return c;
  }
  /** Records one combination. `detail` is stored only for failures (max 200 per check). */
  record(check: string, ok: boolean, detail: unknown): boolean {
    const c = this.get(check);
    c.combinations++;
    if (ok) c.passed++;
    else {
      c.failed++;
      if (c.mismatches.length < 200) c.mismatches.push(detail);
    }
    return ok;
  }
  note(check: string, text: string) {
    this.get(check).note = text;
  }
  save() {
    mkdirSync(OUT_DIR, { recursive: true });
    writeFileSync(
      join(OUT_DIR, `${this.name}.json`),
      JSON.stringify({ script: this.name, checks: [...this.checks.values()] }, null, 2),
    );
    console.log(`\n== ${this.name} summary ==`);
    for (const c of this.checks.values())
      console.log(`${c.check}: ${c.passed}/${c.combinations} passed, ${c.failed} failed`);
  }
}

const b64u = (b: Buffer | string) => Buffer.from(b).toString("base64url");

export function readSecret(): string {
  return readFileSync(join(ROOT, "scripts", "campaign", ".campaign-secret"), "utf8").trim();
}

/** Signs an HS256 JWT with the campaign secret. Header/payload are free-form so tests can forge claims. */
export function signHs256(payload: Record<string, unknown>, header: Record<string, unknown> = { alg: "HS256", typ: "JWT" }): string {
  const h = b64u(JSON.stringify(header));
  const p = b64u(JSON.stringify(payload));
  const sig = createHmac("sha256", readSecret()).update(`${h}.${p}`).digest("base64url");
  return `${h}.${p}.${sig}`;
}

export function decodeJwt(token: string): { header: Record<string, unknown>; payload: Record<string, unknown> } {
  const [h, p] = token.split(".");
  return {
    header: JSON.parse(Buffer.from(h!, "base64url").toString()),
    payload: JSON.parse(Buffer.from(p!, "base64url").toString()),
  };
}

/** Patterns that must never appear in a response: stack frames, SQL/driver text, DB urls, internals. */
const LEAK_PATTERNS: [string, RegExp][] = [
  ["stack frame", /\bat\s+[^\n]*\(?[^\s]*\.(?:ts|js|mjs):\d+:\d+\)?/],
  ["node_modules path", /node_modules/],
  ["db url", /postgres(?:ql)?:\/\//i],
  ["drizzle/query text", /Failed query|drizzle|\bparams:/i],
  ["pg error text", /invalid input syntax|syntax error at or near|relation "[^"]+" does not exist|violates (?:foreign key|unique|check)|column "[^"]+"|PostgresError|ECONNREFUSED/i],
  ["SQL statement", /\b(?:select\s+.+\s+from\s+"?\w+|insert\s+into\s+"?\w+|update\s+"?\w+"?\s+set\b|delete\s+from\s+"?\w+)/i],
  ["secret-ish", /JWT_SECRET|DATABASE_URL/],
  ["windows path", /[A-Za-z]:\\\\?(?:Twiggy|Users)/],
];
export function leaks(text: string): string[] {
  return LEAK_PATTERNS.filter(([, re]) => re.test(text)).map(([n]) => n);
}

export const short = (s: string, n = 300) => (s.length > n ? `${s.slice(0, n)}...(${s.length} chars)` : s);
