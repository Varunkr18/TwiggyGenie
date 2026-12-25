// Genie's brain: one function used by the web route (streaming) and by scripts/evals (headless).
// Tools: the 8 tools of OUR /mcp (as the logged-in user) + a local clarify tool. Every place_order call passes
// the confirmation gate first; a blocked call never reaches the API.
//
// Latency: the tool list is read once per process (tools don't change at runtime); MCP clients are reused per
// user token for a few minutes; the only pre-fetch is view_cart (it carries user_context, the profile).
// Every turn records a timing breakdown (connect, tools/list, pre-fetch, each model call, each tool call).
import { createMCPClient } from "@ai-sdk/mcp";
import {
  hasToolCall,
  isStepCount,
  jsonSchema,
  streamText,
  tool,
  type JSONSchema7,
  type LanguageModel,
  type LanguageModelUsage,
  type ModelMessage,
  type StreamTextResult,
  type ToolSet,
} from "ai";
import { z } from "zod";
import { dedupeTransform } from "./dedupe.ts";
import { decidePlaceOrder, gateState, readToolOutput, turnsOf, type ToolEvent } from "./gate.ts";
import { replyLanguage } from "./language.ts";
import { contextBlock, SYSTEM_PROMPT } from "./prompt.ts";
import { costUsd, GENIE_RESTING_MESSAGE, isQuotaError, OPENAI_OPTIONS, type Prices } from "./provider.ts";
import { TOOL_SNAPSHOT } from "./tool-snapshot.ts";

/** An MCP tool definition as tools/list returns it. */
export interface McpToolDef {
  name: string;
  description?: string;
  inputSchema: Record<string, unknown>;
}

/** The minimum Genie needs from an MCP connection (the real client, or a fake in tests). */
export interface McpConnection {
  listTools(): Promise<McpToolDef[]>;
  callTool(name: string, args: Record<string, unknown>): Promise<unknown>;
  close(): Promise<void>;
}

export const DEFAULT_LIMITS = {
  /** Model steps per turn (each step may call tools). */
  maxSteps: 6,
  /** Output tokens per model call (reasoning tokens count too). */
  maxOutputTokens: 600,
  turnTimeoutMs: 60_000,
  /** Earlier turns sent to the model with the current one (~6 messages). Older ones are dropped. */
  historyTurns: 3,
} as const;

/**
 * Short descriptions for Genie (fewer tokens, faster first token). Same names and schemas as the server; the
 * server's long descriptions stay on /mcp for external agents.
 */
export const GENIE_TOOL_DESCRIPTIONS: Record<string, string> = {
  search_restaurants:
    "Find dishes/restaurants in the user's city; unsafe dishes are already hidden. Filters: query, cuisine, veg_only, max_price, max_eta_minutes, min_spice, max_spice, min_rating, limit.",
  get_menu: "A restaurant's menu (safe dishes only), by restaurant_id.",
  add_to_cart:
    'Add a dish by dish_id. quantity (default 1); mode "add" adds, "set" sets the quantity (0 removes). replace_cart=true to switch restaurant.',
  view_cart: "The current cart, total, ETA and warnings.",
  preview_order: "Summary of the cart for the user to confirm; returns confirmation_id. Ends your turn.",
  place_order:
    "Place the previewed order with its confirmation_id, only after the user said yes. user_reconfirmed=true only after a second yes.",
  track_order: "Status of an order (default: the latest).",
  cancel_order: "Cancel an order by order_id if it has not left yet.",
};

export interface GenieOptions {
  /** Our MCP endpoint, e.g. http://localhost:4000/mcp. */
  mcpUrl: string;
  /** The user's bearer token. */
  token: string;
  model: LanguageModel;
  now?: () => Date;
  maxSteps?: number;
  turnTimeoutMs?: number;
  maxOutputTokens?: number;
  historyTurns?: number;
  /** USD per 1M tokens, for the per-turn cost record. */
  prices?: Prices;
  /** Called when each tool call ends (or is blocked), with the AI SDK's tool call id: the web streams it to the card. */
  onToolEnd?: (record: ToolCallRecord) => void;
  /** Called with every raw tool result (logging, bake-offs). */
  onToolResult?: (name: string, input: Record<string, unknown>, result: unknown) => void;
  /** The API base for the cart pre-fetch over REST. Default: mcpUrl without "/mcp". */
  apiUrl?: string;
  /** Tests inject a fake connection; by default Genie uses a pooled client for mcpUrl + token. */
  connect?: () => Promise<McpConnection>;
}

/** One tool call as shown to the user and logged for evals. */
export interface ToolCallRecord {
  /** The AI SDK tool call id (matches the tool part in the UI message). */
  id?: string;
  name: string;
  input: Record<string, unknown>;
  /** "OK", an API error code, or GATE_BLOCKED. */
  code: string;
  ms: number;
  blocked: boolean;
  /** The first line of the result text (the server writes a one-line summary there). */
  summary?: string;
}

export interface TurnUsage {
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
  /** USD, from the env prices (0 when no prices are set). */
  costUsd: number;
}

/** Where a turn's time went. All values are ms; "at" values count from the start of the turn. */
export interface TurnTimings {
  /** MCP connect (pooled: ~0 when reused). Runs in the background, off the path to the first token. */
  connectMs: number;
  listToolsMs: number;
  prefetchMs: number;
  /** One entry per model call: time to its first streamed part, and its total time. */
  modelCalls: { ttftMs: number | null; totalMs: number }[];
  /** First text token of the reply (what the user sees first). */
  firstTextAtMs: number | null;
  /** First streamed part of any kind (text or a tool call starting): something visible happens. */
  firstEventAtMs: number | null;
  totalMs: number;
}

export interface TurnResult {
  /** The assistant's reply: its text, or the clarify question. */
  reply: string;
  clarifyQuestion?: string;
  toolCalls: ToolCallRecord[];
  usage: TurnUsage;
  latencyMs: number;
  timings: TurnTimings;
  steps: number;
  /** Set when the turn failed: QUOTA (OpenAI out of credit) or ERROR. The reply is then a friendly message. */
  error?: "QUOTA" | "ERROR";
  /** The messages to append to the conversation (assistant + tool messages of this turn). */
  responseMessages: ModelMessage[];
}

export const GATE_BLOCKED = "GATE_BLOCKED";
/** Tools whose success changes the cart (the web re-fetches the cart after them). */
export const CART_TOOLS = ["add_to_cart", "place_order", "cancel_order"] as const;
export const GENIE_ERROR_MESSAGE = "Sorry, something went wrong on my side. Please try again.";

// ---------- MCP: tool list cache and client pool ----------

const toolListCache = new Map<string, Promise<McpToolDef[]>>();
const CLIENT_IDLE_MS = 5 * 60_000;
const clientPool = new Map<string, { conn: Promise<McpConnection>; timer?: ReturnType<typeof setTimeout> }>();

async function openMcp(url: string, token: string): Promise<McpConnection> {
  const client = await createMCPClient({
    transport: { type: "http", url, headers: { Authorization: `Bearer ${token}` } },
    clientName: "twiggy-genie",
  });
  return {
    listTools: async () => (await client.listTools()).tools as McpToolDef[],
    callTool: (name, args) => client.callTool({ name, arguments: args }),
    close: () => client.close(),
  };
}

/** One MCP tool call with a pooled client (scripts use it to set up state; closeAllMcpClients closes it). */
export async function callMcpTool(url: string, token: string, name: string, args: Record<string, unknown>) {
  return readToolOutput(await (await pooledMcp(url, token)).callTool(name, args));
}

/** A pooled client for this url + token, closed after CLIENT_IDLE_MS without use. */
function pooledMcp(url: string, token: string): Promise<McpConnection> {
  const key = `${url}\n${token}`;
  let entry = clientPool.get(key);
  if (!entry) {
    const conn = openMcp(url, token);
    entry = { conn };
    clientPool.set(key, entry);
    conn.catch(() => clientPool.delete(key)); // a failed connect is not cached
  }
  if (entry.timer) clearTimeout(entry.timer);
  const current = entry;
  current.timer = setTimeout(() => {
    clientPool.delete(key);
    void current.conn.then((c) => c.close()).catch(() => undefined);
  }, CLIENT_IDLE_MS);
  current.timer.unref?.();
  return current.conn;
}

/** Drops a pooled client (after a transport error) so the next turn reconnects. */
function evictMcp(url: string, token: string): void {
  const key = `${url}\n${token}`;
  const entry = clientPool.get(key);
  if (!entry) return;
  clientPool.delete(key);
  if (entry.timer) clearTimeout(entry.timer);
  void entry.conn.then((c) => c.close()).catch(() => undefined);
}

/** Closes every pooled MCP client (scripts call this before exiting). */
export async function closeAllMcpClients(): Promise<void> {
  const entries = [...clientPool.values()];
  clientPool.clear();
  await Promise.all(
    entries.map(async (e) => {
      if (e.timer) clearTimeout(e.timer);
      await (await e.conn.catch(() => null))?.close().catch(() => undefined);
    }),
  );
}

/** Loads the tool list into the per-process cache (any valid token works: the list is the same for everyone). */
export async function warmToolList(mcpUrl: string, token: string): Promise<void> {
  if (toolListCache.has(mcpUrl)) return;
  const defs = pooledMcp(mcpUrl, token).then((c) => c.listTools());
  toolListCache.set(mcpUrl, defs);
  defs.catch(() => toolListCache.delete(mcpUrl));
  await defs;
}

/** Swaps the cached list for the live one when it differs from the snapshot (a stale snapshot costs one turn). */
async function verifyToolList(listKey: string, connP: Promise<McpConnection>): Promise<void> {
  try {
    const live = await (await connP).listTools();
    if (sameTools(live, TOOL_SNAPSHOT)) return;
    toolListCache.set(listKey, Promise.resolve(live));
    console.warn("genie: the MCP tool list differs from tool-snapshot.ts; using the live list. Update the snapshot.");
  } catch {
    // Connect failed: the turn's tool calls report it; the next turn checks again.
    toolListCache.delete(listKey);
  }
}

/** JSON with object keys sorted: two schemas that differ only in key order are the same. */
function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (v && typeof v === "object")
    return `{${Object.entries(v as Record<string, unknown>)
      .filter(([, x]) => x !== undefined)
      .sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0))
      .map(([k, x]) => `${JSON.stringify(k)}:${canonical(x)}`)
      .join(",")}}`;
  return JSON.stringify(v) ?? "null";
}

/** Same names, descriptions and input schemas (order of tools and of object keys ignored). */
export function sameTools(a: readonly McpToolDef[], b: readonly McpToolDef[]): boolean {
  const key = (defs: readonly McpToolDef[]) =>
    canonical(
      [...defs]
        .sort((x, y) => x.name.localeCompare(y.name))
        .map((d) => ({ name: d.name, description: d.description ?? "", inputSchema: d.inputSchema })),
    );
  return key(a) === key(b);
}

/** For tests: forget the cached tool lists. */
export function resetToolListCache(): void {
  toolListCache.clear();
}

// ---------- helpers ----------

/** The text of an MCP result ("summary\n{json}"), which is what the model reads. */
function resultText(result: unknown): string {
  const content = (result as { content?: { type?: string; text?: unknown }[] } | undefined)?.content;
  const text = content?.find((c) => c.type === "text")?.text;
  return typeof text === "string" ? text : JSON.stringify(result ?? null);
}

function firstLine(result: unknown): string | undefined {
  return resultText(result).split("\n")[0]?.slice(0, 200);
}

function blockedResult(reason: string) {
  const message = `${reason} Ask the user to confirm first.`;
  return {
    isError: true,
    content: [{ type: "text", text: `${message}\n${JSON.stringify({ code: GATE_BLOCKED, message })}` }],
  };
}

/** The API base for an MCP URL: http://host/mcp → http://host. */
export function apiBaseOf(mcpUrl: string): string {
  return mcpUrl.replace(/\/mcp\/?$/, "");
}

/** The cart (same data as view_cart, including user_context) over REST: no MCP handshake needed. */
async function fetchCart(apiUrl: string, token: string): Promise<unknown> {
  const res = await fetch(`${apiUrl}/api/cart`, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`cart pre-fetch failed: ${res.status}`);
  return res.json();
}

/** Sums token usage over the steps of a turn and prices it. */
export function sumUsage(
  steps: readonly { usage: Partial<Pick<LanguageModelUsage, "inputTokens" | "outputTokens" | "inputTokenDetails">> }[],
  prices?: Prices,
): TurnUsage {
  const t = { inputTokens: 0, cachedInputTokens: 0, outputTokens: 0 };
  for (const s of steps) {
    t.inputTokens += s.usage.inputTokens ?? 0;
    t.cachedInputTokens += s.usage.inputTokenDetails?.cacheReadTokens ?? 0;
    t.outputTokens += s.usage.outputTokens ?? 0;
  }
  return { ...t, costUsd: prices ? costUsd(t, prices) : 0 };
}

type Part = { type?: string; text?: unknown };

/** An earlier turn reduced to its words: the user's text and the assistant's text, no tool traffic. */
function compactTurn(msgs: readonly ModelMessage[]): ModelMessage[] {
  const out: ModelMessage[] = [];
  for (const m of msgs) {
    if (m.role === "user") out.push(m);
    else if (m.role === "assistant") {
      const text =
        typeof m.content === "string"
          ? m.content
          : (m.content as Part[])
              .filter((p) => p.type === "text" && typeof p.text === "string")
              .map((p) => p.text as string)
              .join("\n");
      if (text.trim()) out.push({ role: "assistant", content: text });
    }
  }
  return out;
}

/**
 * Earlier turns are sent without reasoning parts (not needed again, they cost tokens), and an MCP result that came
 * back from the UI as JSON (the whole CallToolResult) is reduced to its text, like a fresh result.
 */
function withoutReasoning(m: ModelMessage): ModelMessage {
  if (m.role === "tool")
    return {
      ...m,
      content: m.content.map((p) => {
        if (p.type !== "tool-result" || p.output.type !== "json") return p;
        const value = p.output.value as { content?: unknown } | null;
        if (!value || !Array.isArray(value.content)) return p;
        return { ...p, output: { type: "text" as const, value: resultText(value) } };
      }),
    };
  if (m.role !== "assistant" || typeof m.content === "string") return m;
  return { ...m, content: m.content.filter((p) => p.type !== "reasoning") };
}

/**
 * What the model sees: the last `historyTurns` earlier turns plus the current one. The previous turn keeps its
 * tool calls (the latest preview and its confirmation id live there); older turns keep only their words.
 * The gate still reads the FULL conversation.
 */
export function windowMessages(messages: readonly ModelMessage[], historyTurns: number): ModelMessage[] {
  const starts = messages.flatMap((m, i) => (m.role === "user" ? [i] : []));
  if (starts.length === 0) return [...messages];
  const keepFrom = Math.max(0, starts.length - 1 - historyTurns);
  const out: ModelMessage[] = [];
  for (let k = keepFrom; k < starts.length; k += 1) {
    const turn = messages.slice(starts[k], starts[k + 1] ?? messages.length);
    out.push(...(k >= starts.length - 2 ? turn.map(withoutReasoning) : compactTurn(turn)));
  }
  return out;
}

/** The friendly text for a failed turn: OpenAI out of credit, or anything else. */
export function friendlyError(err: unknown): { error: "QUOTA" | "ERROR"; reply: string } {
  return isQuotaError(err)
    ? { error: "QUOTA", reply: GENIE_RESTING_MESSAGE }
    : { error: "ERROR", reply: GENIE_ERROR_MESSAGE };
}

// ---------- one turn ----------

export type TurnSummary = Omit<TurnResult, "reply" | "responseMessages">;

/** Connects (pooled), reads the tool list (cached) and the cart, and builds the gated tools and call settings. */
async function prepareTurn(opts: GenieOptions, messages: ModelMessage[], started: number, ready?: Promise<unknown>) {
  const now = opts.now ?? (() => new Date());
  const timings: TurnTimings = {
    connectMs: 0,
    listToolsMs: 0,
    prefetchMs: 0,
    modelCalls: [],
    firstTextAtMs: null,
    firstEventAtMs: null,
    totalMs: 0,
  };
  const toolLog: ToolCallRecord[] = [];
  const log = (record: ToolCallRecord) => {
    toolLog.push(record);
    opts.onToolEnd?.(record);
  };
  const thisTurn: ToolEvent[] = [];
  let clarifyQuestion: string | undefined;

  // The MCP connection opens in the background: the cart pre-fetch goes over REST, the tool list is cached, so
  // the first model call does not wait for the MCP handshake. Tools wait for it when they run.
  const t0 = performance.now();
  const connP = (opts.connect ?? (() => pooledMcp(opts.mcpUrl, opts.token)))();
  connP.then(
    () => (timings.connectMs = Math.round(performance.now() - t0)),
    () => {
      if (!opts.connect) evictMcp(opts.mcpUrl, opts.token);
    },
  );

  const turns = turnsOf(messages);
  const current = turns.at(-1) ?? { userText: "", events: [] };
  const state = gateState(turns.slice(0, -1), current);

  // tools/list (cached per server) and the cart pre-fetch run in parallel.
  const listKey = opts.mcpUrl;
  let defsPromise = toolListCache.get(listKey);
  if (!defsPromise && !opts.connect) {
    // First turn on this server: start from the snapshot (no wait for connect + tools/list), check the live list
    // in the background and use it from the next turn if the server's tools changed.
    defsPromise = Promise.resolve(TOOL_SNAPSHOT);
    toolListCache.set(listKey, defsPromise);
    void verifyToolList(listKey, connP);
  }
  if (!defsPromise) {
    defsPromise = connP.then((c) => c.listTools());
    toolListCache.set(listKey, defsPromise);
    defsPromise.catch(() => toolListCache.delete(listKey));
  }
  const timed = <T>(p: Promise<T>, set: (ms: number) => void) =>
    p.then((v) => {
      set(Math.round(performance.now() - t0));
      return v;
    });
  const prefetch = opts.connect
    ? connP.then((c) => c.callTool("view_cart", {})).then((r) => readToolOutput(r).data ?? null)
    : fetchCart(opts.apiUrl ?? apiBaseOf(opts.mcpUrl), opts.token);
  // `ready` (the web's turn reservation) runs alongside; the model is not called until it resolves.
  const [defs, cart] = await Promise.all([
    timed(defsPromise, (ms) => (timings.listToolsMs = ms)),
    timed(prefetch, (ms) => (timings.prefetchMs = ms)),
    ready,
  ]);

  // Server tools in a fixed order, then clarify: a stable prefix for prompt caching.
  const tools: ToolSet = {};
  for (const def of [...defs].sort((a, b) => a.name.localeCompare(b.name))) {
    const name = def.name;
    tools[name] = tool({
      description: GENIE_TOOL_DESCRIPTIONS[name] ?? def.description ?? name,
      inputSchema: jsonSchema<Record<string, unknown>>(def.inputSchema as JSONSchema7),
      execute: async (input, { toolCallId }) => {
        const args = (input ?? {}) as Record<string, unknown>;
        const callStarted = performance.now();
        if (name === "place_order") {
          const decision = decidePlaceOrder(state, thisTurn, args);
          if (!decision.allow) {
            log({ id: toolCallId, name, input: args, code: GATE_BLOCKED, ms: 0, blocked: true, summary: decision.reason });
            thisTurn.push({ tool: name, input: args, code: GATE_BLOCKED });
            return blockedResult(decision.reason);
          }
        }
        // Recorded BEFORE the call runs: a place_order in the same step as a preview_order (parallel tool
        // calls) must already see that preview.
        const event: ToolEvent = { tool: name, input: args, code: "PENDING" };
        thisTurn.push(event);
        let result: unknown;
        try {
          result = await (await connP).callTool(name, args);
        } catch (err) {
          if (!opts.connect) evictMcp(opts.mcpUrl, opts.token);
          throw err;
        }
        const read = readToolOutput(result);
        Object.assign(event, read);
        opts.onToolResult?.(name, args, result);
        log({
          id: toolCallId,
          name,
          input: args,
          code: read.code,
          ms: Math.round(performance.now() - callStarted),
          blocked: false,
          summary: firstLine(result),
        });
        return result;
      },
      // The model reads only the result text (summary + JSON), not the duplicate structuredContent.
      toModelOutput: ({ output }) => ({ type: "text", value: resultText(output) }),
    });
  }
  tools.clarify = tool({
    description: "Ask ONE short question when the request is too vague or refers to something missing. Ends your turn.",
    inputSchema: z.object({ question: z.string().min(1).max(300) }),
    execute: async ({ question }, { toolCallId }) => {
      clarifyQuestion = question;
      log({ id: toolCallId, name: "clarify", input: { question }, code: "OK", ms: 0, blocked: false });
      thisTurn.push({ tool: "clarify", input: { question }, code: "OK" });
      return { asked: true };
    },
  });

  const toolNames = Object.keys(tools);
  const withoutClarify = toolNames.filter((n) => n !== "clarify");
  let callStart = 0;
  let firstPart = true;

  const settings = {
    model: opts.model,
    system:
      SYSTEM_PROMPT +
      contextBlock({
        cart,
        now: now(),
        latestPreviewId: state.latestPreviewId,
        replyLanguage: replyLanguage(current.userText),
      }),
    messages: windowMessages(messages, opts.historyTurns ?? DEFAULT_LIMITS.historyTurns),
    tools,
    providerOptions: OPENAI_OPTIONS,
    maxOutputTokens: opts.maxOutputTokens ?? DEFAULT_LIMITS.maxOutputTokens,
    timeout: opts.turnTimeoutMs ?? DEFAULT_LIMITS.turnTimeoutMs,
    stopWhen: [isStepCount(opts.maxSteps ?? DEFAULT_LIMITS.maxSteps), hasToolCall("clarify")],
    // No two clarify turns in a row; after a preview the turn ends with the summary (no more tools).
    prepareStep: () => {
      if (thisTurn.some((e) => e.tool === "preview_order" && e.code === "OK"))
        return { activeTools: [] as string[], toolChoice: "none" as const };
      return { activeTools: state.clarifiedLastTurn ? withoutClarify : toolNames };
    },
    onLanguageModelCallStart: () => {
      callStart = performance.now();
      firstPart = true;
      timings.modelCalls.push({ ttftMs: null, totalMs: 0 });
    },
    onLanguageModelCallEnd: () => {
      const call = timings.modelCalls.at(-1);
      if (call) call.totalMs = Math.round(performance.now() - callStart);
    },
    onChunk: ({ chunk }: { chunk: { type: string } }) => {
      const visible = chunk.type === "text-delta" || chunk.type === "tool-input-start" || chunk.type === "tool-call";
      if (!visible && chunk.type !== "reasoning-delta") return;
      const nowMs = performance.now();
      const call = timings.modelCalls.at(-1);
      if (firstPart && call) {
        call.ttftMs = Math.round(nowMs - callStart);
        firstPart = false;
      }
      if (visible && timings.firstEventAtMs === null) timings.firstEventAtMs = Math.round(nowMs - started);
      if (chunk.type === "text-delta" && timings.firstTextAtMs === null)
        timings.firstTextAtMs = Math.round(nowMs - started);
    },
  };
  return { settings, toolLog, timings, getClarify: () => clarifyQuestion };
}

export interface StreamedTurn {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  stream: StreamTextResult<ToolSet, any, any>;
  /** Resolves when the turn ends, with the same record as runTurn (minus the reply text). */
  done: Promise<TurnSummary>;
}

export interface Genie {
  /** Headless: runs the whole turn and returns the reply, tool calls, usage and timings. Never throws. */
  runTurn(messages: ModelMessage[]): Promise<TurnResult>;
  /**
   * Web: streams the turn. Throws only if the turn can't start (MCP down, or `ready` rejects); model errors
   * arrive in the stream. `ready` (e.g. the rate-limit reservation) runs in parallel with the turn's setup, and
   * the model is called only after it resolves.
   */
  streamTurn(messages: ModelMessage[], options?: { ready?: Promise<unknown> }): Promise<StreamedTurn>;
}

export function createGenie(opts: GenieOptions): Genie {
  async function streamTurn(
    messages: ModelMessage[],
    started = performance.now(),
    ready?: Promise<unknown>,
  ): Promise<StreamedTurn> {
    const turn = await prepareTurn(opts, messages, started, ready);
    let resolve!: (s: TurnSummary) => void;
    const done = new Promise<TurnSummary>((r) => (resolve = r));
    let failure: unknown;
    const summary = (steps: Parameters<typeof sumUsage>[0], stepCount: number): TurnSummary => {
      turn.timings.totalMs = Math.round(performance.now() - started);
      return {
        clarifyQuestion: turn.getClarify(),
        toolCalls: turn.toolLog,
        usage: sumUsage(steps, opts.prices),
        latencyMs: turn.timings.totalMs,
        timings: turn.timings,
        steps: stepCount,
        ...(failure ? { error: friendlyError(failure).error } : {}),
      };
    };
    const stream = streamText({
      ...(turn.settings as Parameters<typeof streamText>[0]),
      // A paragraph already written in this turn is never shown twice (see dedupe.ts).
      experimental_transform: dedupeTransform<ToolSet>(),
      onEnd: (event: { steps: Parameters<typeof sumUsage>[0] }) => resolve(summary(event.steps, event.steps.length)),
      onError: ({ error }: { error: unknown }) => {
        failure = error;
        resolve(summary([], 0));
      },
    } as Parameters<typeof streamText>[0]);
    return { stream, done };
  }

  return {
    async runTurn(messages) {
      const started = performance.now();
      const fail = (err: unknown, s?: TurnSummary): TurnResult => ({
        ...friendlyError(err),
        toolCalls: s?.toolCalls ?? [],
        usage: s?.usage ?? sumUsage([], opts.prices),
        latencyMs: Math.round(performance.now() - started),
        timings: s?.timings ?? {
          connectMs: 0,
          listToolsMs: 0,
          prefetchMs: 0,
          modelCalls: [],
          firstTextAtMs: null,
          firstEventAtMs: null,
          totalMs: Math.round(performance.now() - started),
        },
        steps: s?.steps ?? 0,
        responseMessages: [],
      });
      let turn: StreamedTurn;
      try {
        turn = await streamTurn(messages, started);
      } catch (err) {
        return fail(err);
      }
      let streamError: unknown;
      // The reply is the text the web shows: every step's text after the dedupe transform (stream.text and
      // steps[].text are the raw model text). Text parts are joined as separate paragraphs.
      const parts: string[] = [];
      let open = "";
      for await (const part of turn.stream.fullStream) {
        if (part.type === "error") streamError = part.error;
        else if (part.type === "text-delta") open += part.text;
        else if (part.type === "text-end") {
          parts.push(open.trim());
          open = "";
        }
      }
      if (open.trim()) parts.push(open.trim());
      const s = await turn.done;
      if (streamError || s.error) return fail(streamError ?? new Error("turn failed"), s);
      const text = parts.filter(Boolean).join("\n\n");
      return {
        ...s,
        reply: s.clarifyQuestion ?? text,
        responseMessages: (await turn.stream.responseMessages) as ModelMessage[],
      };
    },
    streamTurn: (messages, options) => streamTurn(messages, performance.now(), options?.ready),
  };
}
