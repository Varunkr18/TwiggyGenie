/**
 * Shared MCP helpers for the campaign. Talks to the campaign server only (default http://localhost:4100).
 * Uses the real SDK client (imported from packages/agent's install, as scripts/mcp-smoke.ts does) plus a
 * raw fetch helper for protocol tests. Does not import any app code.
 */
import { Client } from "../../../packages/agent/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js";
import { StreamableHTTPClientTransport } from "../../../packages/agent/node_modules/@modelcontextprotocol/sdk/dist/esm/client/streamableHttp.js";
import type { CallToolResult } from "../../../packages/agent/node_modules/@modelcontextprotocol/sdk/dist/esm/types.js";

export const BASE = process.env.CAMPAIGN_BASE ?? "http://localhost:4100";
export const MCP_URL = `${BASE}/mcp`;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Json = any;

export interface Profile {
  diet?: unknown;
  allergens?: unknown;
  city?: unknown;
  budget?: unknown;
  [k: string]: unknown;
}

/** POST /api/eval/token. Returns status + parsed body (never throws on non-200). */
export async function evalTokenRaw(
  body: unknown,
): Promise<{ status: number; body: Json; ms: number }> {
  const t0 = performance.now();
  const res = await fetch(`${BASE}/api/eval/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
  const text = await res.text();
  let parsed: Json = text;
  try {
    parsed = JSON.parse(text);
  } catch {
    /* keep text */
  }
  return { status: res.status, body: parsed, ms: Math.round(performance.now() - t0) };
}

/** A fresh eval user's token. Throws if the server refuses. */
export async function evalToken(profile: Profile): Promise<string> {
  const r = await evalTokenRaw(profile);
  if (r.status !== 200 || typeof r.body?.token !== "string")
    throw new Error(`eval token ${JSON.stringify(profile)}: HTTP ${r.status} ${JSON.stringify(r.body)}`);
  return r.body.token;
}

export type Outcome =
  | { ok: true; out: Json; text: string; ms: number }
  | { ok: false; code: string; message: string; text: string; ms: number };

/** The {"code","message"} from an isError result's text, else SDK_INPUT_VALIDATION / UNKNOWN_ERROR. */
export function errorOf(result: CallToolResult): { code: string; message: string; text: string } {
  const text = result.content
    .filter((c) => c.type === "text")
    .map((c) => (c as { text: string }).text)
    .join("\n");
  const nl = text.lastIndexOf("\n{");
  if (nl >= 0) {
    try {
      const j = JSON.parse(text.slice(nl + 1));
      if (j && typeof j.code === "string")
        return { code: j.code, message: j.message ?? text, text };
    } catch {
      /* not JSON */
    }
  }
  if (text.includes("Input validation error"))
    return { code: "SDK_INPUT_VALIDATION", message: text, text };
  return { code: "UNKNOWN_ERROR", message: text, text };
}

export class Mcp {
  private constructor(
    readonly client: Client,
    readonly token: string,
  ) {}

  static async connect(token: string, name = "twiggy-campaign"): Promise<Mcp> {
    const client = new Client({ name, version: "1.0.0" });
    const transport = new StreamableHTTPClientTransport(new URL(MCP_URL), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
    });
    await client.connect(transport);
    return new Mcp(client, token);
  }

  /** A fresh eval user + a connected client. */
  static async forProfile(profile: Profile, name?: string): Promise<Mcp> {
    return Mcp.connect(await evalToken(profile), name);
  }

  /** Calls a tool. Never throws: protocol/transport failures come back as code PROTOCOL_ERROR. */
  async call(tool: string, args: Record<string, unknown> = {}): Promise<Outcome> {
    const t0 = performance.now();
    try {
      const result = (await this.client.callTool({ name: tool, arguments: args })) as CallToolResult;
      const ms = Math.round(performance.now() - t0);
      const text = result.content
        .filter((c) => c.type === "text")
        .map((c) => (c as { text: string }).text)
        .join("\n");
      if (result.isError) return { ok: false, ...errorOf(result), ms };
      return { ok: true, out: result.structuredContent, text, ms };
    } catch (err) {
      const ms = Math.round(performance.now() - t0);
      const message = (err as Error).message;
      return { ok: false, code: "PROTOCOL_ERROR", message, text: message, ms };
    }
  }

  async close(): Promise<void> {
    await this.client.close().catch(() => undefined);
  }
}

/** Raw HTTP to /mcp (for malformed-request and auth tests). */
export async function rawMcp(opts: {
  method?: string;
  token?: string | null;
  headers?: Record<string, string>;
  body?: string;
}): Promise<{ status: number; headers: Headers; text: string; ms: number }> {
  const t0 = performance.now();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
    ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
    ...opts.headers,
  };
  const res = await fetch(MCP_URL, {
    method: opts.method ?? "POST",
    headers,
    body: opts.method === "GET" || opts.method === "DELETE" ? undefined : opts.body,
  });
  const text = await res.text();
  return { status: res.status, headers: res.headers, text, ms: Math.round(performance.now() - t0) };
}

/** Runs fn over items with at most `limit` in flight (default 8, the campaign cap). */
export async function pool<T, R>(
  items: readonly T[],
  fn: (item: T, index: number) => Promise<R>,
  limit = 8,
): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i] as T, i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

/** p50/p95/max of a list of ms. */
export function percentiles(ms: number[]): { n: number; p50: number; p95: number; max: number } {
  const s = [...ms].sort((a, b) => a - b);
  const at = (q: number) => s[Math.min(s.length - 1, Math.ceil(q * s.length) - 1)] ?? 0;
  return { n: s.length, p50: at(0.5), p95: at(0.95), max: s[s.length - 1] ?? 0 };
}

/** Prints an estimated runtime line (every campaign script does this before its main loop). */
export function estimate(label: string, calls: number, msPerCall = 1000, concurrency = 8): number {
  const min = (calls * msPerCall) / concurrency / 60000;
  console.log(
    `[estimate] ${label}: ${calls} calls × ~${msPerCall} ms / ${concurrency} concurrent ≈ ${min.toFixed(1)} min`,
  );
  return min;
}
