// LOCAL_FAKE_NOW: local runs only. Never on Vercel or in production, and only the process env can set it.
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { localClock } from "./clock.js";

const FAKE = "2026-12-24T18:15:00Z";
const REAL = Date.parse("2026-12-23T06:30:00Z");

describe("localClock", () => {
  it("starts at LOCAL_FAKE_NOW in a local run and keeps running", () => {
    let real = REAL;
    const clock = localClock({ LOCAL_FAKE_NOW: FAKE }, () => real)!;
    expect(clock().toISOString()).toBe("2026-12-24T18:15:00.000Z");
    real += 60_000;
    expect(clock().toISOString()).toBe("2026-12-24T18:16:00.000Z");
  });

  it.each([
    ["on Vercel", { VERCEL: "1", LOCAL_FAKE_NOW: FAKE }],
    ["on Vercel (any value)", { VERCEL: "true", NODE_ENV: "development", LOCAL_FAKE_NOW: FAKE }],
    ["in production", { NODE_ENV: "production", LOCAL_FAKE_NOW: FAKE }],
    ["when unset", {}],
    ["when not a time", { LOCAL_FAKE_NOW: "tomorrow-ish" }],
  ])("is ignored %s (real time is used)", (_, env) => {
    expect(localClock(env as Record<string, string>, () => REAL)).toBeUndefined();
  });

  it("is read only in clock.ts, and only index.ts (process.env at startup) builds it", () => {
    const src = join(import.meta.dirname);
    const files = (function walk(dir: string): string[] {
      return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
        e.isDirectory() ? walk(join(dir, e.name)) : e.name.endsWith(".ts") && !e.name.endsWith(".test.ts") ? [join(dir, e.name)] : [],
      );
    })(src);
    const rel = (f: string) => relative(src, f).replace(/\\/g, "/");
    const mentions = files.filter((f) => readFileSync(f, "utf8").includes("LOCAL_FAKE_NOW")).map(rel);
    expect(mentions.sort()).toEqual(["clock.ts", "index.ts"]);
    const callers = files.filter((f) => /localClock\(/.test(readFileSync(f, "utf8"))).map(rel);
    expect(callers.sort()).toEqual(["clock.ts", "index.ts"]);
    expect(readFileSync(join(src, "index.ts"), "utf8")).toContain("localClock(process.env)");
  });
});
