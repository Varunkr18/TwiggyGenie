import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "dotenv";

/** The monorepo root: the nearest folder above this file with pnpm-workspace.yaml. */
export const repoRoot = (() => {
  let dir = dirname(fileURLToPath(import.meta.url));
  while (!existsSync(join(dir, "pnpm-workspace.yaml"))) {
    const parent = dirname(dir);
    if (parent === dir)
      throw new Error("could not find the repo root (pnpm-workspace.yaml)");
    dir = parent;
  }
  return dir;
})();

let loaded = false;

/** Loads the root .env once. Values already in process.env (CI, Vercel) win. Never prints values. */
export function loadEnv(): void {
  if (loaded) return;
  loaded = true;
  config({ path: join(repoRoot, ".env"), quiet: true });
}

/** Returns an env var or throws an error that names the variable (never its value). */
export function requireEnv(name: string): string {
  loadEnv();
  const value = process.env[name];
  if (!value)
    throw new Error(`${name} is not set. Add it to .env (see .env.example).`);
  return value;
}
