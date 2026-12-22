import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { safeTestDatabaseUrl } from "./targets.js";

const KEYS = [
  "DATABASE_URL",
  "DATABASE_URL_UNPOOLED",
  "TEST_DATABASE_URL",
] as const;
const MAIN_POOLED =
  "postgresql://u:p@ep-main-1-pooler.ap-southeast-1.aws.neon.tech/neondb";
const MAIN_DIRECT =
  "postgresql://u:p@ep-main-1.ap-southeast-1.aws.neon.tech/neondb";
const TEST =
  "postgresql://u:p@ep-test-2-pooler.ap-southeast-1.aws.neon.tech/neondb";

describe("safeTestDatabaseUrl", () => {
  let saved: Partial<Record<(typeof KEYS)[number], string>>;
  beforeEach(() => {
    saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
  });
  afterEach(() => {
    for (const k of KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  });

  it("refuses when TEST_DATABASE_URL is missing", () => {
    process.env.TEST_DATABASE_URL = "";
    expect(() => safeTestDatabaseUrl()).toThrow(/TEST_DATABASE_URL is not set/);
  });

  it("refuses when TEST_DATABASE_URL equals DATABASE_URL", () => {
    Object.assign(process.env, {
      DATABASE_URL: MAIN_POOLED,
      DATABASE_URL_UNPOOLED: MAIN_DIRECT,
      TEST_DATABASE_URL: MAIN_POOLED,
    });
    expect(() => safeTestDatabaseUrl()).toThrow(
      /same database as DATABASE_URL/,
    );
  });

  it("refuses when TEST_DATABASE_URL is the main database's direct host", () => {
    Object.assign(process.env, {
      DATABASE_URL: MAIN_POOLED,
      DATABASE_URL_UNPOOLED: MAIN_DIRECT,
      TEST_DATABASE_URL: MAIN_DIRECT,
    });
    expect(() => safeTestDatabaseUrl()).toThrow(/same database/);
  });

  it("accepts a separate test database", () => {
    Object.assign(process.env, {
      DATABASE_URL: MAIN_POOLED,
      DATABASE_URL_UNPOOLED: MAIN_DIRECT,
      TEST_DATABASE_URL: TEST,
    });
    expect(safeTestDatabaseUrl()).toBe(TEST);
  });
});
