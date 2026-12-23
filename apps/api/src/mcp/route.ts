// /mcp: Streamable HTTP, stateless. A new McpServer + transport per POST (docs/PLAN.md section 8).
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import cors from "cors";
import express, {
  type ErrorRequestHandler,
  type RequestHandler,
  Router,
} from "express";
import { type AuthDeps, authenticate } from "../auth/require-user.js";
import { sendError } from "../http/errors.js";
import type { Commerce } from "../services/index.js";
import type { AuthUser } from "../users/service.js";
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
    async (req, res) => {
      const server = createMcpServer({
        user: res.locals.user as AuthUser,
        commerce: deps.commerce,
        getDb: deps.getDb,
      });
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
      });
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
