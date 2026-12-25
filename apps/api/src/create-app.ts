import cors from "cors";
import express, {
  type ErrorRequestHandler,
  type Express,
  type RequestHandler,
} from "express";
import { rateLimit } from "express-rate-limit";
import helmet from "helmet";
import { createPasswords, DEFAULT_BCRYPT_COST } from "./auth/password.js";
import { isConnectionError } from "./db/connection.js";
import type { Db } from "./db/index.js";
import {
  queryStatsScope,
  requestLog,
  requestLogEnabled,
} from "./db/query-stats.js";
import { rateLimitKey } from "./http/client-key.js";
import { ApiError, DB_UNAVAILABLE_MESSAGE, sendError } from "./http/errors.js";
import { authRouter } from "./routes/auth.js";
import { evalRouter } from "./routes/eval.js";
import {
  cartRouter,
  ordersRouter,
  restaurantsRouter,
} from "./routes/commerce.js";
import { TOOL_NAMES } from "./mcp/instructions.js";
import { mcpRouter } from "./mcp/route.js";
import { demoRouter } from "./routes/demo.js";
import { meRouter } from "./routes/me.js";
import { publicRouter } from "./routes/public.js";
import { DEFAULT_GENIE_LIMITS, type GenieLimits, genieRouter } from "./routes/genie.js";
import { createCommerce } from "./services/index.js";

export interface RateLimitSetting {
  windowMs: number;
  limit: number;
}

export interface AppDeps {
  /** Called per request, so /health never needs a database. */
  getDb: () => Db;
  jwtSecret: string;
  webOrigin: string;
  bcryptCost?: number;
  /** Clock for confirmations and order times (tests move it). Default: real time. */
  now?: () => Date;
  /** SIM_SPEED: > 1 speeds up the order timeline. Default 1. */
  simSpeed?: number;
  rateLimits?: { signup?: RateLimitSetting; login?: RateLimitSetting; public?: RateLimitSetting };
  /**
   * INTERNAL_API_KEY: required by /api/genie/turns and /api/demo/guest (unset = they refuse every call); also lets the
   * Genie web server forward the visitor's IP for rate limits.
   */
  internalApiKey?: string;
  /** Genie chat limits: per user per window, and per day across all users. */
  genie?: Partial<GenieLimits>;
}

const DEFAULT_LIMITS = {
  signup: { windowMs: 60 * 60_000, limit: 10 },
  login: { windowMs: 15 * 60_000, limit: 20 },
  public: { windowMs: 60_000, limit: 60 },
} satisfies Record<string, RateLimitSetting>;

function limiter(
  setting: RateLimitSetting,
  internalApiKey: string | undefined,
): RequestHandler {
  return rateLimit({
    ...setting,
    keyGenerator: (req) => rateLimitKey(req, internalApiKey),
    standardHeaders: "draft-8",
    legacyHeaders: false,
    handler: (_req, res) =>
      sendError(
        res,
        429,
        "RATE_LIMITED",
        "Too many attempts from this address. Wait a few minutes, then try again.",
      ),
  });
}

/** Logs only safe facts: DrizzleQueryError messages hold bind params (emails, hashes). */
function safeErrorSummary(err: unknown): string {
  if (!(err instanceof Error)) return typeof err;
  const cause = (err as { cause?: { code?: unknown } }).cause;
  const code = typeof cause?.code === "string" ? ` (pg ${cause.code})` : "";
  return `${err.name}${code}`;
}

const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof ApiError) {
    sendError(res, err.status, err.code, err.message);
    return;
  }
  // body-parser errors carry the raw body (passwords): fixed messages only, never log them.
  const type = (err as { type?: unknown } | null)?.type;
  if (type === "entity.parse.failed") {
    sendError(
      res,
      400,
      "VALIDATION_ERROR",
      "The request body is not valid JSON. Send a JSON object.",
    );
    return;
  }
  if (type === "entity.too.large") {
    sendError(
      res,
      413,
      "VALIDATION_ERROR",
      "The request body is larger than 100kb. Send a smaller body.",
    );
    return;
  }
  if (typeof type === "string") {
    sendError(
      res,
      400,
      "VALIDATION_ERROR",
      "The request body could not be read. Send a UTF-8 JSON object.",
    );
    return;
  }
  if (isConnectionError(err)) {
    console.error(`[api] database connection error: ${safeErrorSummary(err)}`);
    sendError(res, 503, "INTERNAL_ERROR", DB_UNAVAILABLE_MESSAGE);
    return;
  }
  console.error(`[api] unhandled error: ${safeErrorSummary(err)}`);
  sendError(
    res,
    500,
    "INTERNAL_ERROR",
    "Something went wrong on the server. Try again in a moment.",
  );
};

/** "add_to_cart " for an MCP tool call, "initialize " for other MCP methods, "" otherwise. Never echoes input. */
function describeRequest(req: { body?: unknown }): string {
  const body = req.body as { method?: unknown; params?: { name?: unknown } } | undefined;
  if (Array.isArray(req.body)) return "batch ";
  if (!body || typeof body.method !== "string") return "";
  if (body.method === "tools/call") {
    const name = body.params?.name;
    return `${TOOL_NAMES.includes(name as never) ? String(name) : "unknown-tool"} `;
  }
  return /^[a-z/]{1,40}$/.test(body.method) ? `${body.method} ` : "";
}

/** GET /: what this service is and how to start. No database, no secrets. */
export const SERVICE_INFO = {
  service: "Twiggy Genie API",
  endpoints: {
    health: "GET /health",
    evalToken: "POST /api/eval/token",
    mcp: "POST /mcp (MCP Streamable HTTP, Authorization: Bearer <token>)",
  },
  howToGetToken:
    'POST /api/eval/token with {"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500} returns {"token"}; send it as Authorization: Bearer <token> to /mcp.',
} as const;

export function createApp(deps: AppDeps): Express {
  const app = express();
  const auth = { getDb: deps.getDb, jwtSecret: deps.jwtSecret };
  const limits = { ...DEFAULT_LIMITS, ...deps.rateLimits };

  // Vercel's edge is the one proxy in front of us: req.ip (and so the login/signup limits) uses the client's
  // address from X-Forwarded-For instead of the proxy's.
  app.set("trust proxy", 1);
  app.use(helmet());
  if (requestLogEnabled()) app.use(requestLog(describeRequest));

  app.get("/", (_req, res) => {
    res.json(SERVICE_INFO);
  });

  app.get("/health", (_req, res) => {
    res.json({ status: "ok" });
  });

  const api = express.Router();
  api.use(cors({ origin: deps.webOrigin }));
  api.use("/eval", evalRouter(auth));
  api.use(express.json({ limit: "100kb" }), queryStatsScope);
  const commerce = createCommerce({
    getDb: deps.getDb,
    now: deps.now ?? (() => new Date()),
    simSpeed: deps.simSpeed ?? 1,
  });
  api.use(
    "/auth",
    authRouter({
      ...auth,
      passwords: createPasswords(deps.bcryptCost ?? DEFAULT_BCRYPT_COST),
      signupLimiter: limiter(limits.signup, deps.internalApiKey),
      loginLimiter: limiter(limits.login, deps.internalApiKey),
    }),
  );
  api.use(
    "/public",
    publicRouter({
      getDb: deps.getDb,
      now: deps.now ?? (() => new Date()),
      limiter: limiter(limits.public, deps.internalApiKey),
    }),
  );
  api.use("/me", meRouter(auth, commerce));
  api.use(
    "/demo",
    demoRouter({ ...auth, internalApiKey: deps.internalApiKey, now: deps.now ?? (() => new Date()) }),
  );
  api.use(
    "/genie",
    genieRouter(auth, {
      ...DEFAULT_GENIE_LIMITS,
      ...deps.genie,
      now: deps.now ?? (() => new Date()),
      internalApiKey: deps.internalApiKey,
    }),
  );
  api.use("/restaurants", restaurantsRouter(auth, commerce));
  api.use("/cart", cartRouter(auth, commerce));
  api.use("/orders", ordersRouter(auth, commerce));
  app.use("/api", api);
  app.use("/mcp", mcpRouter({ ...auth, commerce }));

  app.use((_req, res) => {
    sendError(
      res,
      404,
      "NOT_FOUND",
      "No such route. Check the method and path (see docs/PLAN.md).",
    );
  });
  app.use(errorHandler);

  return app;
}
