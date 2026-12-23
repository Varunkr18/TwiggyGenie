// /mcp: Streamable HTTP, stateless. A new McpServer + transport per POST (docs/PLAN.md section 8).
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import cors from "cors";
import express, {
  type ErrorRequestHandler,
  type RequestHandler,
  Router,
} from "express";
import { type AuthDeps, authenticate } from "../auth/require-user.js";
import { queryStatsScope } from "../db/query-stats.js";
import { sendError } from "../http/errors.js";
import type { Commerce } from "../services/index.js";
import type { AuthUser } from "../users/service.js";
import { isJsonRpcMessage, rewriteSdkError } from "./hints.js";
import { logAfterResponse, type PendingToolCall } from "./log.js";
import { createMcpServer } from "./server.js";

export const MCP_UNAUTHORIZED_MESSAGE =
  "Missing or invalid bearer token. Get a token from POST /api/eval/token (or POST /api/auth/login), " +
  "then send 'Authorization: Bearer <token>' on every /mcp request.";

const jsonRpcError = (code: number, message: string) => ({
  jsonrpc: "2.0",
  error: { code, message },
  id: null,
});

export function mcpRouter(deps: AuthDeps & { commerce: Commerce }): Router {
  const router = Router();

  // duration_ms in tool_calls covers the whole request: from here (before auth) until the response is sent.
  router.use((_req, res, next) => {
    res.locals.mcpStarted = performance.now();
    next();
  });

  // Bearer tokens, no cookies: any origin may call /mcp.
  router.use(
    cors({
      origin: "*",
      methods: ["GET", "POST", "DELETE", "OPTIONS"],
      allowedHeaders: [
        "Authorization",
        "Content-Type",
        "Mcp-Protocol-Version",
        "Mcp-Session-Id",
        "Last-Event-ID",
      ],
      exposedHeaders: ["Mcp-Session-Id"],
      maxAge: 86_400,
    }),
  );

  const methodNotAllowed: RequestHandler = (_req, res) => {
    res
      .status(405)
      .set("Allow", "POST")
      .json(
        jsonRpcError(
          -32000,
          "Method not allowed. This MCP server is stateless: send JSON-RPC messages with POST /mcp.",
        ),
      );
  };
  router.get("/", methodNotAllowed);
  router.delete("/", methodNotAllowed);

  // Auth before anything else (even before the body is parsed).
  const requireMcpUser: RequestHandler = async (req, res, next) => {
    const user = await authenticate(req.headers.authorization, deps);
    if (!user) {
      res.setHeader("WWW-Authenticate", "Bearer");
      sendError(res, 401, "UNAUTHORIZED", MCP_UNAUTHORIZED_MESSAGE);
      return;
    }
    res.locals.user = user;
    next();
  };

  router.post(
    "/",
    requireMcpUser,
    express.json({ limit: "100kb" }),
    queryStatsScope,
    async (req, res) => {
      const body: unknown = req.body;
      const messages = Array.isArray(body) ? body : [body];
      if (messages.length === 0 || !messages.every(isJsonRpcMessage)) {
        res
          .status(400)
          .json(
            jsonRpcError(
              -32600,
              'Invalid Request: send one JSON-RPC 2.0 message (or a non-empty array of them) with jsonrpc "2.0", ' +
                "a method string, an optional string or number id and optional object params.",
            ),
          );
        return;
      }
      // tools/call arguments by request id, so errors can be rewritten with a hint for that call.
      const callArgs = new Map<unknown, unknown>();
      for (const m of messages as { id?: unknown; method?: unknown; params?: { arguments?: unknown } }[])
        if (m.method === "tools/call" && m.id !== undefined) callArgs.set(m.id, m.params?.arguments);

      const logs: PendingToolCall[] = [];
      const server = createMcpServer({
        user: res.locals.user as AuthUser,
        commerce: deps.commerce,
        logs,
      });
      // Registered now (inside the request) so waitUntil keeps a Vercel Function alive for the insert.
      logAfterResponse(res, deps.getDb, logs, res.locals.mcpStarted as number);
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
      });
      // SDK-made errors (schema validation, unknown tool) get our {code, message} shape and a next step.
      const send = transport.send.bind(transport);
      transport.send = (message, options) => {
        const result = (message as { id?: unknown; result?: { isError?: boolean; content?: { text?: unknown }[] } })
          .result;
        const text = result?.isError ? result.content?.[0]?.text : undefined;
        if (typeof text === "string") {
          const id = (message as { id?: unknown }).id;
          const replaced = rewriteSdkError(text, callArgs.get(id));
          if (replaced) return send({ ...message, result: replaced } as typeof message, options);
        }
        return send(message, options);
      };
      res.on("close", () => {
        void transport.close();
        void server.close();
      });
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    },
  );

  // Body problems on /mcp are answered as JSON-RPC errors (fixed text, never the body).
  const onError: ErrorRequestHandler = (err, _req, res, next) => {
    const type = (err as { type?: unknown } | null)?.type;
    if (type === "entity.parse.failed") {
      res
        .status(400)
        .json(jsonRpcError(-32700, "Parse error: the body is not valid JSON."));
      return;
    }
    if (type === "entity.too.large") {
      res
        .status(413)
        .json(
          jsonRpcError(
            -32600,
            "Invalid request: the body is larger than 100kb.",
          ),
        );
      return;
    }
    next(err);
  };
  router.use(onError);

  return router;
}
