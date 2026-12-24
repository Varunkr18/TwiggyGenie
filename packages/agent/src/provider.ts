// The language model: OpenAI Responses API only. Model ids and prices come from env, never hardcoded:
// GENIE_MODEL / EVAL_USER_MODEL, and GENIE_PRICE_* / EVAL_USER_PRICE_* (USD per 1M tokens).
import { createOpenAI, type OpenAILanguageModelResponsesOptions } from "@ai-sdk/openai";
import type { LanguageModel } from "ai";

export type ModelRole = "genie" | "eval_user";
type Env = Record<string, string | undefined>;

const PREFIX: Record<ModelRole, string> = {
  genie: "GENIE",
  eval_user: "EVAL_USER",
};

/** The model id for a role, or a clear error naming the env variable (never its value). */
export function modelId(env: Env, role: ModelRole): string {
  const name = `${PREFIX[role]}_MODEL`;
  const id = env[name]?.trim();
  if (!id) throw new Error(`${name} is not set. Add it to .env (see .env.example).`);
  return id;
}

/** Builds the model for a role. An explicit id overrides the env model. */
export function createModel(env: Env, role: ModelRole, idOverride?: string): LanguageModel {
  const id = idOverride ?? modelId(env, role);
  const key = env.OPENAI_API_KEY;
  if (!key) throw new Error("OPENAI_API_KEY is not set. Add it to .env.");
  return createOpenAI({ apiKey: key }).responses(id);
}

/**
 * Provider options for every Genie call: the lowest reasoning effort gpt-6-luna supports ("none"), parallel tool
 * calls allowed (several searches in one step; the gate records each call before it runs), and no server-side
 * storage of the chat.
 */
export const OPENAI_OPTIONS = {
  openai: {
    reasoningEffort: "none",
    store: false,
    parallelToolCalls: true,
    // One stable key: requests share the cached prefix (system prompt + tools) across users.
    promptCacheKey: "twiggy-genie-v1",
  } satisfies OpenAILanguageModelResponsesOptions,
};

/** USD per 1M tokens. Cached input defaults to the full input price (a safe over-estimate). */
export interface Prices {
  inPerM: number;
  cachedInPerM: number;
  outPerM: number;
}

function num(env: Env, name: string): number | undefined {
  const raw = env[name]?.trim();
  if (!raw) return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) throw new Error(`${name} must be a non-negative number.`);
  return n;
}

/** Prices for a role from env; missing prices count as 0 (cost then reads as unknown, not free). */
export function pricesFor(env: Env, role: ModelRole): Prices {
  const p = PREFIX[role];
  const inPerM = num(env, `${p}_PRICE_IN_PER_M`) ?? 0;
  return {
    inPerM,
    cachedInPerM: num(env, `${p}_PRICE_CACHED_IN_PER_M`) ?? inPerM,
    outPerM: num(env, `${p}_PRICE_OUT_PER_M`) ?? 0,
  };
}

export interface TokenCount {
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
}

/** USD cost of a token count. inputTokens includes the cached ones. */
export function costUsd(t: TokenCount, prices: Prices): number {
  const uncached = Math.max(0, t.inputTokens - t.cachedInputTokens);
  return (
    (uncached * prices.inPerM + t.cachedInputTokens * prices.cachedInPerM + t.outputTokens * prices.outPerM) /
    1_000_000
  );
}

/** True when an error is OpenAI saying the account is out of credit or over quota (not a per-minute limit). */
export function isQuotaError(err: unknown): boolean {
  const seen = new Set<unknown>();
  let e: unknown = err;
  while (e && typeof e === "object" && !seen.has(e)) {
    seen.add(e);
    const o = e as { statusCode?: number; responseBody?: string; message?: string; cause?: unknown; lastError?: unknown };
    const text = `${o.message ?? ""} ${o.responseBody ?? ""}`.toLowerCase();
    if (/insufficient_quota|billing|exceeded your current quota|billing_hard_limit/.test(text)) return true;
    if (o.statusCode === 402) return true;
    e = o.lastError ?? o.cause;
  }
  return false;
}

export const GENIE_RESTING_MESSAGE = "Genie is resting, please try again later.";
