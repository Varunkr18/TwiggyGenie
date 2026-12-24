import { existsSync } from "node:fs";
import { resolve } from "node:path";
import type { NextConfig } from "next";

// Local dev and tests: the monorepo keeps one .env at the repo root (Next only reads apps/web/.env*).
// Values already in the environment win. On Vercel the platform provides the env, so nothing is loaded.
const rootEnv = resolve(process.cwd(), "../../.env");
if (!process.env.VERCEL && existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const nextConfig: NextConfig = {
  // Workspace packages ship TypeScript source; their relative imports use explicit .ts paths so Turbopack,
  // esbuild (API bundle), tsx and vitest all resolve them the same way.
  transpilePackages: ["@twiggy/shared", "@twiggy/agent"],
  poweredByHeader: false,
  // Playwright uses its own build folder, so it can run beside a developer's `next dev` (one per folder).
  distDir: process.env.NEXT_DIST_DIR || ".next",
};

export default nextConfig;
