import { describe, expect, it } from "vitest";
import { costUsd, createModel, isQuotaError, modelId, pricesFor } from "./provider.ts";

describe("model and prices from env", () => {
  it("reads the model id per role and names the missing variable", () => {
    expect(modelId({ GENIE_MODEL: " gpt-6-luna " }, "genie")).toBe("gpt-6-luna");
    expect(() => modelId({}, "eval_user")).toThrow("EVAL_USER_MODEL is not set");
  });

  it("needs OPENAI_API_KEY and never echoes it", () => {
    expect(() => createModel({ GENIE_MODEL: "m" }, "genie")).toThrow("OPENAI_API_KEY is not set");
    const model = createModel({ GENIE_MODEL: "m", OPENAI_API_KEY: "sk-test-not-real" }, "genie");
    expect(JSON.stringify(model)).not.toContain("sk-test-not-real");
  });

  it("cached input defaults to the input price; missing prices are 0", () => {
    expect(pricesFor({ GENIE_PRICE_IN_PER_M: "0.05", GENIE_PRICE_OUT_PER_M: "0.25" }, "genie")).toEqual({
      inPerM: 0.05,
      cachedInPerM: 0.05,
      outPerM: 0.25,
    });
    expect(pricesFor({ EVAL_USER_PRICE_IN_PER_M: "1", EVAL_USER_PRICE_CACHED_IN_PER_M: "0.1" }, "eval_user")).toEqual({
      inPerM: 1,
      cachedInPerM: 0.1,
      outPerM: 0,
    });
    expect(() => pricesFor({ GENIE_PRICE_IN_PER_M: "cheap" }, "genie")).toThrow("GENIE_PRICE_IN_PER_M must be");
  });

  it("costUsd prices uncached, cached and output tokens", () => {
    const prices = { inPerM: 0.05, cachedInPerM: 0.01, outPerM: 0.25 };
    expect(costUsd({ inputTokens: 10_000, cachedInputTokens: 8_000, outputTokens: 400 }, prices)).toBeCloseTo(
      (2_000 * 0.05 + 8_000 * 0.01 + 400 * 0.25) / 1e6,
      12,
    );
  });
});

describe("isQuotaError", () => {
  it.each([
    [{ statusCode: 429, responseBody: '{"error":{"code":"insufficient_quota"}}' }],
    [{ message: "You exceeded your current quota, please check your plan and billing details." }],
    [{ statusCode: 402 }],
    [{ message: "RetryError", lastError: { statusCode: 429, responseBody: "insufficient_quota" } }],
    [{ message: "wrapped", cause: { message: "billing_hard_limit_reached" } }],
  ])("quota/billing: %j", (err) => {
    expect(isQuotaError(err)).toBe(true);
  });

  it.each([
    [{ statusCode: 429, responseBody: '{"error":{"code":"rate_limit_exceeded"}}' }],
    [new Error("socket hang up")],
    [null],
    ["insufficient"],
  ])("not quota: %j", (err) => {
    expect(isQuotaError(err)).toBe(false);
  });
});
