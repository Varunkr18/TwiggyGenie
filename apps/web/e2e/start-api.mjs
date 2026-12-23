// Starts the local API for the Playwright smoke test, pointed at the TEST database (never main).
// Reads the root .env without printing anything; refuses when TEST_DATABASE_URL is missing.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "../../..");
const envFile = resolve(root, ".env");
if (existsSync(envFile)) process.loadEnvFile(envFile);
if (!process.env.TEST_DATABASE_URL) {
  console.error(
    "e2e: TEST_DATABASE_URL is not set; refusing to start the API.",
  );
  process.exit(1);
}

const child = spawn(
  "pnpm",
  ["--filter", "@twiggy/api", "exec", "tsx", "src/index.ts"],
  {
    cwd: root,
    stdio: "inherit",
    shell: process.platform === "win32",
    env: {
      ...process.env,
      DATABASE_URL: process.env.TEST_DATABASE_URL,
      DATABASE_URL_UNPOOLED: process.env.TEST_DATABASE_URL,
      PORT: process.env.E2E_API_PORT ?? "4100",
      WEB_ORIGIN: `http://localhost:${process.env.E2E_WEB_PORT ?? "3100"}`,
    },
  },
);
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => child.kill(sig));
child.on("exit", (code) => process.exit(code ?? 0));
