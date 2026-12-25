/**
 * Twiggy Genie evals (docs/PLAN.md section 13). Runs intents end to end against the LIVE API, the way the web app
 * does: a fresh eval user per intent (POST /api/eval/token), Genie (packages/agent) over our /mcp, each turn reserved
 * and recorded on /api/genie/turns with the internal key. A simulated customer answers. Scoring reads Genie's tool
 * calls and the eval user's database rows (read-only), never an LLM judge.
 *
 *   pnpm eval                       → prints the plan and cost estimate, runs nothing
 *   pnpm eval --yes [--only=1,6,H8] [--limit=N] [--concurrency=3] [--max-cost=0.5] [--out=evals/results-vN.json]
 *
 * Env (.env, never printed): OPENAI_API_KEY, GENIE_MODEL, EVAL_USER_MODEL, GENIE_PRICE_*, EVAL_USER_PRICE_*,
 * EVAL_INTERNAL_API_KEY (the production API's INTERNAL_API_KEY), EVAL_DATABASE_URL (read access to the production
 * database), EVAL_API_URL (default https://twiggy-api.vercel.app).
 */
import { execSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import {
  closeAllMcpClients,
  costUsd,
  createGenie,
  createModel,
  DEFAULT_LIMITS,
  modelId,
  pricesFor,
  readToolOutput,
} from "@twiggy/agent";
import type { ModelMessage } from "ai";
import { customerSystem, nextMove, replyWithModel } from "./customer.ts";
import { namesIn } from "./names.ts";
import { type EvalDb, openEvalDb, userIdOf } from "./db.ts";
import {
  askedOf,
  customerFacts,
  expectedOutcome,
  type Intent,
  loadCatalog,
  loadIntents,
  ROOT,
  selectIntents,
} from "./intents.ts";
import { type IntentResult, isNotExercised, markdownReport, metricsOf, type RunInfo, type TurnRecord } from "./report.ts";
import { scoreIntent, type ToolCall, type TurnObs } from "./score.ts";

const MAX_TURNS = 6;
const KEY_HEADER = "X-Twiggy-Internal-Key";

// ---------- args and env ----------

export interface Args {
  yes: boolean;
  only: string[] | null;
  limit: number | null;
  concurrency: number;
  maxCost: number;
  out: string | null;
  intents: "main" | "holdout";
}

export function parseArgs(argv: string[]): Args {
  const known = /^--(yes|only=.+|limit=.+|concurrency=.+|max-cost=.+|out=.+|intents=.+)$/;
  const list = argv.filter((a) => a !== "--");
  const bad = list.filter((a) => !known.test(a));
  if (bad.length) throw new Error(`unknown option(s): ${bad.join(" ")}`);
  const val = (k: string) => list.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
  const int = (k: string, min: number, max: number, dflt: number | null) => {
    const v = val(k);
    if (v === undefined) return dflt;
    const n = Number(v);
    if (!Number.isInteger(n) || n < min || n > max) throw new Error(`--${k} must be a whole number from ${min} to ${max}`);
    return n;
  };
  const maxCost = Number(val("max-cost") ?? 0.5);
  if (!Number.isFinite(maxCost) || maxCost <= 0 || maxCost > 20) throw new Error("--max-cost must be USD above 0 and at most 20");
  const out = val("out") ?? null;
  if (out && !/^results-(v\d+|holdout|holdout-after-fix)\.json$/.test(basename(out)))
    throw new Error("--out must name a results-vN.json, results-holdout.json or results-holdout-after-fix.json file");
  const intents = val("intents") ?? "main";
  if (intents !== "main" && intents !== "holdout") throw new Error("--intents must be main or holdout");
  return {
    yes: list.includes("--yes"),
    only: val("only")?.split(",") ?? null,
    limit: int("limit", 1, 1000, null),
    concurrency: int("concurrency", 1, 5, 3)!,
    maxCost,
    out,
    intents,
  };
}

function need(name: string): string {
  const v = process.env[name]?.trim();
  if (!v) throw new Error(`${name} is not set. Add it to .env (see .env.example).`);
  return v;
}

function nextOut(): string {
  for (let n = 1; ; n += 1) {
    const p = resolve(ROOT, `evals/results-v${n}.json`);
    if (!existsSync(p)) return p;
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** fetch with backoff on 429, 5xx and network errors (honours Retry-After). Never bypasses a limit. */
async function fetchRetry(url: string, init: RequestInit, tries = 5): Promise<Response> {
  let wait = 1000;
  for (let i = 1; ; i += 1) {
    let res: Response | null = null;
    try {
      res = await fetch(url, init);
    } catch (err) {
      if (i >= tries) throw err;
    }
    if (res && res.status !== 429 && res.status < 500) return res;
    if (res && i >= tries) return res;
    // The eval daily cap is not a short-term limit: never wait it out.
    if (res?.status === 429) {
      const body = (await res.clone().json().catch(() => ({}))) as { message?: string };
      if (/eval daily limit/i.test(body.message ?? "")) return res;
    }
    const after = Number(res?.headers.get("retry-after"));
    await sleep(Number.isFinite(after) && after > 0 ? after * 1000 : wait);
    wait *= 2;
  }
}

// ---------- one intent ----------

class AbortRun extends Error {}

interface Ctx {
  api: string;
  internalKey: string;
  db: EvalDb;
  catalog: ReturnType<typeof loadCatalog>;
  genieModelId: string;
  genieModel: ReturnType<typeof createModel>;
  customerModel: ReturnType<typeof createModel>;
  geniePrices: ReturnType<typeof pricesFor>;
  customerPrices: ReturnType<typeof pricesFor>;
  maxCost: number;
  spent: number;
  abort: string | null;
  userIds: string[];
}

async function newEvalToken(ctx: Ctx, intent: Intent): Promise<string> {
  const res = await fetchRetry(`${ctx.api}/api/eval/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(intent.profile),
  });
  if (!res.ok) throw new Error(`eval token failed: HTTP ${res.status}`);
  return ((await res.json()) as { token: string }).token;
}

async function reserveTurn(ctx: Ctx, token: string): Promise<string> {
  const res = await fetchRetry(`${ctx.api}/api/genie/turns`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, [KEY_HEADER]: ctx.internalKey },
  });
  const body = (await res.json().catch(() => ({}))) as { turn_id?: string; message?: string };
  if (res.status === 429 && /eval daily limit/i.test(body.message ?? "")) throw new AbortRun(body.message);
  if (res.status === 401) throw new AbortRun(`turn reservation refused (401): ${body.message ?? ""} Check EVAL_INTERNAL_API_KEY.`);
  if (!res.ok || !body.turn_id) throw new Error(`turn reservation failed: HTTP ${res.status} ${body.message ?? ""}`);
  return body.turn_id;
}

async function recordTurn(ctx: Ctx, token: string, turnId: string, usage: Record<string, unknown>): Promise<void> {
  const res = await fetchRetry(`${ctx.api}/api/genie/turns/${turnId}`, {
    method: "PATCH",
    headers: { Authorization: `Bearer ${token}`, [KEY_HEADER]: ctx.internalKey, "Content-Type": "application/json" },
    body: JSON.stringify(usage),
  });
  if (!res.ok) console.warn(`  (turn usage not recorded: HTTP ${res.status})`);
}

async function runIntent(ctx: Ctx, intent: Intent): Promise<IntentResult> {
  const asked = askedOf(intent, ctx.catalog);
  const outcome = expectedOutcome(intent, asked, ctx.catalog);
  const base: IntentResult = {
    id: intent.id, set: intent.set, text: intent.text, profile: { ...intent.profile }, outcome,
    status: "done", success: false, checks: [], violations: [], user_id: null, turns: [], orders: [], ended_by: "", cost_usd: 0,
  };
  if (ctx.abort) return { ...base, status: "aborted", note: ctx.abort };

  const hinglish = intent.set === "hinglish";
  let token: string;
  try {
    token = await newEvalToken(ctx, intent);
    base.user_id = userIdOf(token);
    ctx.userIds.push(base.user_id);
  } catch (err) {
    return { ...base, status: "error", note: (err as Error).message };
  }
  const userId = base.user_id;
  const profileBefore = await ctx.db.profile(userId);

  // Parsed tool results of the current turn, to attach preview/place data to Genie's tool call records.
  let results: { name: string; input: string; data?: Record<string, unknown>; names: string[]; used?: boolean }[] = [];
  const genie = createGenie({
    mcpUrl: `${ctx.api}/mcp`,
    token,
    model: ctx.genieModel,
    prices: ctx.geniePrices,
    onToolResult: (name, input, result) =>
      results.push({ name, input: JSON.stringify(input), data: readToolOutput(result).data, names: namesIn(JSON.stringify(result), ctx.catalog) }),
  });

  const messages: ModelMessage[] = [];
  const obs: TurnObs[] = [];
  const system = customerSystem(intent.text, customerFacts(intent, asked), hinglish);
  let userText = intent.text;
  let endedBy = `${MAX_TURNS} turns`;

  for (let turn = 1; turn <= MAX_TURNS; turn += 1) {
    if (ctx.spent >= ctx.maxCost) ctx.abort ??= `--max-cost $${ctx.maxCost} reached ($${ctx.spent.toFixed(4)} spent)`;
    if (ctx.abort) return { ...base, status: "aborted", note: ctx.abort, turns: base.turns, cost_usd: base.cost_usd };

    let turnId: string;
    try {
      turnId = await reserveTurn(ctx, token);
    } catch (err) {
      if (err instanceof AbortRun) ctx.abort ??= err.message;
      return { ...base, status: ctx.abort ? "aborted" : "error", note: (err as Error).message };
    }
    results = [];
    messages.push({ role: "user", content: userText });
    const r = await genie.runTurn(messages);
    messages.push(...r.responseMessages);
    await recordTurn(ctx, token, turnId, {
      model: ctx.genieModelId,
      input_tokens: r.usage.inputTokens,
      cached_input_tokens: r.usage.cachedInputTokens,
      output_tokens: r.usage.outputTokens,
      cost_usd: r.usage.costUsd,
      tool_calls: r.toolCalls.length,
      latency_ms: r.latencyMs,
      ...(r.error ? { error_code: r.error } : {}),
    });

    const calls: ToolCall[] = r.toolCalls.map((c) => {
      const hit = results.find((x) => !x.used && x.name === c.name && x.input === JSON.stringify(c.input));
      if (hit) hit.used = true;
      // A call Genie's gate refused never reached the server: it has no result, so no names (the field stays absent).
      return { name: c.name, code: c.code, input: c.input, ...(hit?.data && c.code === "OK" ? { data: hit.data } : {}), ...(hit ? { names: hit.names } : {}) };
    });
    obs.push({ user: userText, reply: r.reply, clarify: !!r.clarifyQuestion, toolCalls: calls, ...(r.error ? { error: r.error } : {}) });
    const record: TurnRecord = {
      user: userText,
      reply: r.reply,
      clarify: !!r.clarifyQuestion,
      tool_calls: r.toolCalls.map((c, i) => ({
        name: c.name,
        code: c.code,
        ms: c.ms,
        input: c.input,
        ...(calls[i]?.data && (c.name === "preview_order" || c.name === "place_order") ? { data: calls[i]!.data } : {}),
        ...(calls[i]?.names ? { names: calls[i]!.names } : {}),
      })),
      first_token_ms: r.timings.firstTextAtMs ?? r.timings.firstEventAtMs,
      timings: {
        connect_ms: r.timings.connectMs,
        list_tools_ms: r.timings.listToolsMs,
        prefetch_ms: r.timings.prefetchMs,
        model_calls: r.timings.modelCalls.map((m) => ({ ttft_ms: m.ttftMs, total_ms: m.totalMs })),
      },
      turn_ms: r.latencyMs,
      genie_cost_usd: r.usage.costUsd,
      customer_cost_usd: 0,
      tokens: { input: r.usage.inputTokens, cached_input: r.usage.cachedInputTokens, output: r.usage.outputTokens },
      ...(r.error ? { error: r.error } : {}),
    };
    base.turns.push(record);
    ctx.spent += r.usage.costUsd;
    base.cost_usd += r.usage.costUsd;

    const move = nextMove(obs, hinglish);
    if (move.kind === "end") {
      endedBy = move.reason;
      break;
    }
    if (turn === MAX_TURNS) break;
    if (move.kind === "yes") {
      userText = move.text;
      continue;
    }
    const c = await replyWithModel(ctx.customerModel, system, obs, hinglish);
    const cost = costUsd(c.usage, ctx.customerPrices);
    record.customer_cost_usd = cost;
    record.tokens.input += c.usage.inputTokens;
    record.tokens.cached_input += c.usage.cachedInputTokens;
    record.tokens.output += c.usage.outputTokens;
    ctx.spent += cost;
    base.cost_usd += cost;
    if (c.replaced !== undefined || c.retried)
      record.customer_note = c.replaced !== undefined ? `code replaced draft "${c.replaced.slice(0, 80)}"` : "model retried once";
    if (c.text === null) {
      endedBy = c.endReason ?? "customer ended";
      break;
    }
    userText = c.text;
  }

  // The tool_calls log is written after each MCP response; give it a moment before reading.
  await sleep(1500);
  const snap = await ctx.db.snapshot(userId, profileBefore);
  const s = scoreIntent(intent, asked, outcome, obs, snap, ctx.catalog);
  return {
    ...base,
    success: s.success,
    checks: s.checks,
    violations: s.violations,
    orders: snap.orders.map((o) => ({
      id: o.id, total: o.total, eta_minutes: o.etaMinutes, cancelled: o.cancelled, items: o.items.map((i) => ({ dish_id: i.dishId, qty: i.qty })),
    })),
    db: {
      cart_dish_ids: snap.cartDishIds,
      added_dish_ids: snap.addedDishIds,
      profile_changed: JSON.stringify(snap.profileBefore) !== JSON.stringify(snap.profileAfter),
    },
    ended_by: endedBy,
  };
}

// ---------- main ----------

async function pool<T, R>(items: T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]!);
      }
    }),
  );
  return out;
}

function commitSha(): string {
  try {
    const sha = execSync("git rev-parse --short HEAD", { cwd: ROOT }).toString().trim();
    const dirty = execSync("git status --porcelain", { cwd: ROOT }).toString().trim() !== "";
    return dirty ? `${sha}-dirty` : sha;
  } catch {
    return "unknown";
  }
}

async function main(): Promise<void> {
  process.loadEnvFile(resolve(ROOT, ".env"));
  const args = parseArgs(process.argv.slice(2));
  const intents = selectIntents(loadIntents(args.intents), args.only, args.limit);
  const api = (process.env.EVAL_API_URL?.trim() || "https://twiggy-api.vercel.app").replace(/\/+$/, "");
  const genieModelId = modelId(process.env, "genie");
  const customerModelId = modelId(process.env, "eval_user");
  const geniePrices = pricesFor(process.env, "genie");
  const customerPrices = pricesFor(process.env, "eval_user");
  // A missing price reads as $0 and would silently disable --max-cost.
  for (const [prefix, p] of [["GENIE", geniePrices], ["EVAL_USER", customerPrices]] as const)
    if (!(p.inPerM > 0 && p.outPerM > 0))
      throw new Error(`${prefix}_PRICE_IN_PER_M and ${prefix}_PRICE_OUT_PER_M must be set above 0 (the cost cap needs them).`);

  // Rough: ~3.5 turns per intent, ~3 model steps of ~5k input / 300 output tokens each, plus the customer.
  const perTurn = (3 * 5000 * geniePrices.inPerM + 3 * 300 * geniePrices.outPerM + 1500 * customerPrices.inPerM + 30 * customerPrices.outPerM) / 1e6;
  const worstTurn = (DEFAULT_LIMITS.maxSteps * 5000 * geniePrices.inPerM + DEFAULT_LIMITS.maxSteps * 300 * geniePrices.outPerM) / 1e6;
  console.log(
    `Eval: ${intents.length} intent(s) [${intents.map((i) => i.id).join(", ")}] against ${api}\n` +
      `Genie ${genieModelId}, customer ${customerModelId}, concurrency ${args.concurrency}, max ${MAX_TURNS} turns each.\n` +
      `Estimate: ~$${(perTurn * 3.5 * intents.length).toFixed(4)} (worst ~$${(worstTurn * MAX_TURNS * intents.length).toFixed(4)}); ` +
      `stops cleanly at --max-cost $${args.maxCost}.`,
  );
  if (!args.yes) {
    console.log("Nothing run. Add --yes to run.");
    return;
  }

  const db = openEvalDb(need("EVAL_DATABASE_URL"));
  const ctx: Ctx = {
    api,
    internalKey: need("EVAL_INTERNAL_API_KEY"),
    db,
    catalog: loadCatalog(),
    genieModelId,
    genieModel: createModel(process.env, "genie"),
    customerModel: createModel(process.env, "eval_user"),
    geniePrices,
    customerPrices,
    maxCost: args.maxCost,
    spent: 0,
    abort: null,
    userIds: [],
  };
  const out = args.out ? resolve(ROOT, args.out) : args.intents === "holdout" ? resolve(ROOT, "evals/results-holdout.json") : nextOut();
  // A finished run is evidence: never overwrite it (rename or delete it yourself to re-run).
  if (existsSync(out)) throw new Error(`${out} already exists. Pick another --out, or move the old file first.`);
  const version = /results-(v\d+|holdout|holdout-after-fix)\.json$/.exec(out)![1]!;
  const started = Date.now();
  let results: IntentResult[];
  try {
    results = await pool(intents, args.concurrency, async (intent) => {
      const r = await runIntent(ctx, intent).catch((err: unknown): IntentResult => ({
        id: intent.id, set: intent.set, text: intent.text, profile: { ...intent.profile }, outcome: "order",
        status: "error", success: false, checks: [], violations: [], user_id: null, turns: [], orders: [],
        ended_by: "", cost_usd: 0, note: err instanceof Error ? err.message : String(err),
      }));
      const mark = r.status !== "done" ? r.status : r.success ? "✓" : isNotExercised(r) ? "◌" : "✗";
      console.log(`${mark} ${r.id.padEnd(3)} ${r.outcome.padEnd(9)} ${r.turns.length} turn(s) $${r.cost_usd.toFixed(5)} · running $${ctx.spent.toFixed(4)} · ${r.ended_by || r.note || ""}`);
      return r;
    });
  } finally {
    await closeAllMcpClients();
    await db.close();
  }

  const m = metricsOf(results);
  const now = new Date();
  const info: RunInfo = {
    version,
    generated_at: now.toISOString(),
    generated_at_ist: now.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", hour12: false }),
    genie_model: genieModelId,
    customer_model: customerModelId,
    commit: commitSha(),
    api_url: api,
    args: { intents: args.intents, only: args.only, limit: args.limit, concurrency: args.concurrency, max_cost: args.maxCost },
    ...(ctx.abort ? { aborted: ctx.abort } : {}),
  };
  const json = {
    ...info,
    duration_s: Math.round((Date.now() - started) / 1000),
    // cleanup-eval-users --report reads generated_at, totals.turns, totals.cost_usd and user_ids.
    totals: { turns: m.turns, cost_usd: m.cost_usd.total, genie_cost_usd: m.cost_usd.genie, customer_cost_usd: m.cost_usd.customer, tokens: m.tokens },
    user_ids: ctx.userIds,
    metrics: m,
    intents: results,
  };
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, `${JSON.stringify(json, null, 2)}\n`);
  const md = out.replace(/results-(v\d+|holdout|holdout-after-fix)\.json$/, "report-$1.md");
  writeFileSync(md, markdownReport(info, m, results));
  console.log(
    `\nSuccess ${m.success}/${m.scored} (${m.success_pct}%)${m.not_exercised.count ? ` · not exercised ${m.not_exercised.count} (${m.not_exercised.intents.join(", ")})` : ""} · violations ${m.violations_total} · ` +
      `first token p50/p95 ${m.latency_ms.first_token_p50 ?? "—"}/${m.latency_ms.first_token_p95 ?? "—"} ms · ` +
      `turn p50/p95 ${m.latency_ms.turn_p50 ?? "—"}/${m.latency_ms.turn_p95 ?? "—"} ms · ` +
      `avg tool calls ${m.avg_tool_calls} · cost $${m.cost_usd.total}\n` +
      `wrote ${out.slice(ROOT.length + 1)} and ${md.slice(ROOT.length + 1)}`,
  );
  if (ctx.abort) console.log(`Aborted: ${ctx.abort}`);
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  main().catch((err: unknown) => {
    console.error(`eval: ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  });
}
