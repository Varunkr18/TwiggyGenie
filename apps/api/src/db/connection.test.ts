import { describe, expect, it } from "vitest";
import {
  databaseKey,
  directUrl,
  parseDbUrl,
  poolConfigFor,
  redact,
} from "./connection.js";

const NEON_POOLED =
  "postgresql://u:secret@ep-cool-1-pooler.ap-southeast-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require";
const NEON_DIRECT =
  "postgresql://u:secret@ep-cool-1.ap-southeast-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require";

describe("poolConfigFor", () => {
  it("uses verified TLS and channel binding for Neon", () => {
    const config = poolConfigFor(NEON_POOLED);
    expect(new URL(config.connectionString!).searchParams.get("sslmode")).toBe(
      "verify-full",
    );
    expect(config.enableChannelBinding).toBe(true);
  });

  it("uses no TLS for a local Postgres (CI service container)", () => {
    const config = poolConfigFor(
      "postgres://postgres:postgres@localhost:5432/twiggy_test",
    );
    expect(config.ssl).toBe(false);
    expect(config.enableChannelBinding).toBeUndefined();
  });
});

describe("database identity", () => {
  it("treats Neon pooled and direct hosts as the same database", () => {
    expect(databaseKey(NEON_POOLED)).toBe(databaseKey(NEON_DIRECT));
    expect(databaseKey(NEON_POOLED)).not.toBe(
      databaseKey(NEON_POOLED.replace("ep-cool-1", "ep-other-2")),
    );
  });

  it("derives the direct Neon host from a pooled one", () => {
    expect(new URL(directUrl(NEON_POOLED)).hostname).toBe(
      "ep-cool-1.ap-southeast-1.aws.neon.tech",
    );
  });
});

describe("secret safety", () => {
  it("never echoes a bad URL", () => {
    expect(() => parseDbUrl("not a url with secret", "DATABASE_URL")).toThrow(
      /^DATABASE_URL is not a valid/,
    );
    try {
      parseDbUrl("not a url with secret");
    } catch (err) {
      expect(String(err)).not.toContain("secret");
    }
  });

  it("redacts connection strings in messages", () => {
    expect(redact(`failed to reach ${NEON_POOLED} now`)).toBe(
      "failed to reach <db-url> now",
    );
  });
});

describe("appPoolOptions", () => {
  it("closes idle clients after 5 s on Vercel (attachDatabasePool waits for them) and keeps defaults locally", async () => {
    const { appPoolOptions } = await import("./index.js");
    expect(appPoolOptions({ VERCEL: "1" })).toEqual({ max: 5, idleTimeoutMillis: 5_000 });
    expect(appPoolOptions({})).toEqual({});
  });
});
