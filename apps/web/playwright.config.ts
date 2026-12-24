import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig, devices } from "@playwright/test";

// The smoke test runs the API (on the TEST database) and the web app on their own ports.
const rootEnv = resolve(__dirname, "../../.env");
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const API_PORT = process.env.E2E_API_PORT ?? "4100";
// Test-only key shared by the e2e API and web server (for /api/demo/guest); never the .env value.
const E2E_INTERNAL_KEY = "e2e-only-internal-key-0123456789abcdef";
const WEB_PORT = process.env.E2E_WEB_PORT ?? "3100";
// Default: a production build (next build + next start), the same router, prefetching and caching as the live
// site. E2E_MODE=dev runs next dev instead (faster to start, but it never prefetches, so it hides some bugs).
const isDev = process.env.E2E_MODE === "dev";
const webCommand = isDev
  ? `pnpm exec next dev --port ${WEB_PORT}`
  : `pnpm exec next build && pnpm exec next start --port ${WEB_PORT}`;

export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  reporter: "list",
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      command: "node e2e/start-api.mjs",
      url: `http://localhost:${API_PORT}/health`,
      timeout: 120_000,
      reuseExistingServer: false,
      // The mock model costs nothing, so the shared daily turn cap (60 a day on the test database) is lifted here.
      // SIM_SPEED=120: a whole order timeline (about 30 min) takes about 15 s, so the tracker test can watch it.
      env: {
        E2E_API_PORT: API_PORT,
        E2E_WEB_PORT: WEB_PORT,
        GENIE_DAILY_TURN_CAP: "100000",
        SIM_SPEED: "120",
        INTERNAL_API_KEY: E2E_INTERNAL_KEY,
      },
    },
    {
      command: webCommand,
      url: `http://localhost:${WEB_PORT}`,
      timeout: 420_000,
      reuseExistingServer: false,
      // GENIE_MOCK=1: the scripted mock model. Playwright and CI never call OpenAI.
      env: {
        TWIGGY_API_URL: `http://localhost:${API_PORT}`,
        GENIE_MOCK: "1",
        OPENAI_API_KEY: "",
        NEXT_DIST_DIR: ".next-e2e",
        INTERNAL_API_KEY: E2E_INTERNAL_KEY,
      },
    },
  ],
});
