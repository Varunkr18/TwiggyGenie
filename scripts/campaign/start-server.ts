/**
 * Campaign-only launcher: runs the real API on port 4100 against the TEST database.
 *
 *   pnpm exec tsx scripts/campaign/start-server.ts
 *
 * - Loads .env exactly like the app (dotenv, values never printed), then, for THIS process only:
 *   DATABASE_URL = TEST_DATABASE_URL, PORT = 4100, SIM_SPEED = 20 (1 timeline minute = 3 s).
 * - JWT_SECRET = a fresh random secret made here, never the real one. It is written to
 *   scripts/campaign/.campaign-secret (gitignored) so only the protocol agent can sign test tokens.
 *   The file is deleted when this process exits.
 * .env is not edited. No app code is changed.
 */
import { randomBytes } from "node:crypto";
import { rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadEnv } from "../../apps/api/src/env.ts";

const here = dirname(fileURLToPath(import.meta.url));
const secretFile = join(here, ".campaign-secret");
const pidFile = join(here, ".server.pid");

loadEnv();
const testUrl = process.env.TEST_DATABASE_URL;
if (!testUrl) {
  console.error("TEST_DATABASE_URL is not set; refusing to start.");
  process.exit(1);
}
if (testUrl === process.env.DATABASE_URL) {
  console.error("TEST_DATABASE_URL equals DATABASE_URL; refusing to start.");
  process.exit(1);
}
process.env.DATABASE_URL = testUrl;
process.env.PORT = "4100";
process.env.SIM_SPEED = process.env.CAMPAIGN_SIM_SPEED ?? "20";
const secret = randomBytes(48).toString("hex");
process.env.JWT_SECRET = secret;
writeFileSync(secretFile, secret, { mode: 0o600 });
writeFileSync(pidFile, String(process.pid));

const cleanup = () => {
  rmSync(secretFile, { force: true });
  rmSync(pidFile, { force: true });
};
process.on("exit", cleanup);
for (const s of ["SIGINT", "SIGTERM", "SIGBREAK"] as const)
  process.on(s, () => {
    cleanup();
    process.exit(0);
  });

console.log(
  `campaign server: test database, port 4100, SIM_SPEED ${process.env.SIM_SPEED}, random JWT secret`,
);
await import("../../apps/api/src/index.ts");
