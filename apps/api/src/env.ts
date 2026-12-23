import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "dotenv";

/** The nearest folder at or above `start` holding pnpm-workspace.yaml, or undefined (e.g. inside a Vercel Function). */
export function findRepoRoot(
  start = dirname(fileURLToPath(import.meta.url)),
): string | undefined {
  let dir = start;
  while (!existsSync(join(dir, "pnpm-workspace.yaml"))) {
    const parent = dirname(dir);
    if (parent === dir) return undefined;
    dir = parent;
  }
  return dir;
}

/** The monorepo root, for local tools that read repo files (seed, tests). Throws when there is none. */
export function requireRepoRoot(): string {
  const root = findRepoRoot();
  if (!root)
    throw new Error("could not find the repo root (pnpm-workspace.yaml)");
  return root;
}

/** The .env file to load: none on Vercel (VERCEL is set) or without a repo root, since the platform provides the env. */
export function envFilePath(
  env: Record<string, string | undefined>,
  root: string | undefined,
): string | undefined {
  if (env.VERCEL || !root) return undefined;
  return join(root, ".env");
}

let loaded = false;

/** Loads the root .env once (local dev, CI, scripts). Values already in process.env win. Never prints values. */
export function loadEnv(): void {
  if (loaded) return;
  loaded = true;
  const path = envFilePath(process.env, findRepoRoot());
  if (path) config({ path, quiet: true });
}

/** Returns an env var or throws an error that names the variable (never its value). */
export function requireEnv(name: string): string {
  loadEnv();
  const value = process.env[name];
  if (!value)
    throw new Error(`${name} is not set. Add it to .env (see .env.example).`);
  return value;
}
