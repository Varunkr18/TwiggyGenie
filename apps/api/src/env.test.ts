import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { envFilePath, findRepoRoot, requireRepoRoot } from "./env.js";

const outside = mkdtempSync(join(tmpdir(), "twiggy-env-"));
afterAll(() => rmSync(outside, { recursive: true, force: true }));

describe("env loader", () => {
  it("finds the monorepo root from the source tree", () => {
    const root = requireRepoRoot();
    expect(existsSync(join(root, "pnpm-workspace.yaml"))).toBe(true);
  });

  it("returns undefined instead of throwing when there is no pnpm-workspace.yaml above (a Vercel Function)", () => {
    expect(findRepoRoot(outside)).toBeUndefined();
  });

  it("reads the root .env locally", () => {
    expect(envFilePath({}, "/repo")).toBe(join("/repo", ".env"));
  });

  it("reads no .env file on Vercel or without a repo root", () => {
    expect(envFilePath({ VERCEL: "1" }, "/repo")).toBeUndefined();
    expect(envFilePath({}, undefined)).toBeUndefined();
  });
});
