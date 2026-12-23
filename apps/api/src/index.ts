import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { closeDb, getDb } from "./db/index.js";

let config;
try {
  config = loadConfig();
} catch (err) {
  // The message names the variable and the rule, never its value.
  console.error(`api refused to start: ${(err as Error).message}`);
  process.exit(1);
}

const server = createApp({
  getDb,
  jwtSecret: config.jwtSecret,
  webOrigin: config.webOrigin,
  simSpeed: config.simSpeed,
}).listen(config.port, () => {
  console.log(`api listening on http://localhost:${config.port}`);
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    server.close(() => void closeDb().finally(() => process.exit(0)));
  });
}
