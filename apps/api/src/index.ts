import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { closeDb, getDb } from "./db/index.js";
import { settleToolLogs } from "./mcp/log.js";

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
