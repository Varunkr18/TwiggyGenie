import { existsSync } from "node:fs";
import { resolve } from "node:path";
import type { NextConfig } from "next";

// Local dev and tests: the monorepo keeps one .env at the repo root (Next only reads apps/web/.env*).
// Values already in the environment win. On Vercel the platform provides the env, so nothing is loaded.
const rootEnv = resolve(process.cwd(), "../../.env");
if (!process.env.VERCEL && existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const nextConfig: NextConfig = {
  // @twiggy/shared ships TypeScript source.
  transpilePackages: ["@twiggy/shared"],
  poweredByHeader: false,
};

export default nextConfig;
