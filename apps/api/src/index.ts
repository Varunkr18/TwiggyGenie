// The API entry. On Vercel (zero-config Express) the default export is the app and Vercel serves it as one
// Function; locally (`pnpm dev`, `pnpm start`) it also listens on PORT.
import type { Express } from "express";
import { type Config, loadConfig } from "./config.js";
import { createApp } from "./create-app.js";
import { closeDb, getDb } from "./db/index.js";
import { settleToolLogs } from "./mcp/log.js";

const onVercel = Boolean(process.env.VERCEL);

let config: Config;
try {
  config = loadConfig();
} catch (err) {
  // The message names the variable and the rule, never its value.
  const message = `api refused to start: ${(err as Error).message}`;
  if (onVercel) throw new Error(message, { cause: err });
  console.error(message);
  process.exit(1);
}

// Local only (sanity chats at a simulated time): LOCAL_FAKE_NOW=<ISO time> starts the clock there and lets it run.
// Never read on Vercel.
const fakeStart = onVercel ? NaN : Date.parse(process.env.LOCAL_FAKE_NOW ?? "");
const now = Number.isFinite(fakeStart)
  ? (() => {
      const offset = fakeStart - Date.now();
      console.log("api: LOCAL_FAKE_NOW is set, the clock is simulated");
      return () => new Date(Date.now() + offset);
    })()
  : undefined;

const app: Express = createApp({
  getDb,
  now,
  jwtSecret: config.jwtSecret,
  webOrigin: config.webOrigin,
  simSpeed: config.simSpeed,
  internalApiKey: config.internalApiKey,
  genie: { dailyTurnCap: config.genieDailyTurnCap },
});

export default app;

if (!onVercel) listen(app, config.port);

function listen(app: Express, port: number): void {
  const server = app.listen(port, () => {
    console.log(`api listening on http://localhost:${port}`);
  });

  // A header block over Node's limit (e.g. a 50 KB Authorization header) gets a JSON answer, not an empty 431.
  // Local server only: on Vercel the platform applies its own header limits.
  server.on("clientError", (err: NodeJS.ErrnoException, socket) => {
    if (!socket.writable) return;
    if (err.code === "HPE_HEADER_OVERFLOW") {
      const body = JSON.stringify({
        code: "VALIDATION_ERROR",
        message:
          "The request headers are too large. Send a normal 'Authorization: Bearer <token>' header with a token from POST /api/eval/token.",
      });
      socket.end(
        "HTTP/1.1 431 Request Header Fields Too Large\r\nContent-Type: application/json\r\n" +
          `WWW-Authenticate: Bearer\r\nContent-Length: ${Buffer.byteLength(body)}\r\nConnection: close\r\n\r\n${body}`,
      );
      return;
    }
    socket.end("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
  });

  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, () => {
      server.close(
        () =>
          void settleToolLogs()
            .then(closeDb)
            .finally(() => process.exit(0)),
      );
    });
  }
}
