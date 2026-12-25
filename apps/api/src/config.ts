import { loadEnv } from "./env.js";

export const MIN_JWT_SECRET_LENGTH = 32;
export const DEFAULT_WEB_ORIGIN = "http://localhost:3000";

export interface Config {
  jwtSecret: string;
  /** The one browser origin allowed to call /api (CORS). */
  webOrigin: string;
  port: number;
  /** Speeds up the order timeline for demos (SIM_SPEED, default 1). */
  simSpeed: number;
  /**
   * INTERNAL_API_KEY (optional): the shared key the Genie web server (and the eval runner) sends. Required by
   * /api/genie/turns and /api/demo/guest (unset = those refuse every call); also trusts the forwarded visitor IP.
   */
  internalApiKey?: string;
  /** GENIE_DAILY_TURN_CAP: Genie chat turns per day across all users (protects the OpenAI credit). Default 60. */
  genieDailyTurnCap: number;
  /** EVAL_DAILY_TURN_CAP: turns per day for eval guests (guest_kind 'eval'), counted apart from the public cap. Default 400. */
  evalDailyTurnCap: number;
}

export const DEFAULT_GENIE_DAILY_TURN_CAP = 60;
export const DEFAULT_EVAL_DAILY_TURN_CAP = 400;

function turnCap(env: Record<string, string | undefined>, name: string, fallback: number): number {
  const cap = Number(env[name]?.trim() || fallback);
  if (!Number.isInteger(cap) || cap < 0 || cap > 100_000)
    throw new Error(`${name} must be a whole number from 0 to 100000.`);
  return cap;
}

/** Validates the env. Errors name the variable and the rule, never the value. */
export function parseConfig(env: Record<string, string | undefined>): Config {
  const jwtSecret = env.JWT_SECRET;
  if (!jwtSecret)
    throw new Error(
      "JWT_SECRET is not set. Add it to .env (see .env.example).",
    );
  if (jwtSecret.length < MIN_JWT_SECRET_LENGTH)
    throw new Error(
      `JWT_SECRET must be at least ${MIN_JWT_SECRET_LENGTH} characters.`,
    );

  // cors turns an empty origin into "*": always send a concrete origin.
  const webOrigin = (env.WEB_ORIGIN?.trim() || DEFAULT_WEB_ORIGIN).replace(
    /\/+$/,
    "",
  );

  const port = Number(env.PORT ?? 4000);
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error("PORT must be a whole number between 1 and 65535.");

  const simSpeed = Number(env.SIM_SPEED?.trim() || 1);
  if (!Number.isFinite(simSpeed) || simSpeed <= 0 || simSpeed > 1000)
    throw new Error("SIM_SPEED must be a number above 0 and at most 1000.");

  const internalApiKey = env.INTERNAL_API_KEY?.trim() || undefined;
  if (internalApiKey && internalApiKey.length < MIN_JWT_SECRET_LENGTH)
    throw new Error(
      `INTERNAL_API_KEY must be at least ${MIN_JWT_SECRET_LENGTH} characters.`,
    );

  const genieDailyTurnCap = turnCap(env, "GENIE_DAILY_TURN_CAP", DEFAULT_GENIE_DAILY_TURN_CAP);
  const evalDailyTurnCap = turnCap(env, "EVAL_DAILY_TURN_CAP", DEFAULT_EVAL_DAILY_TURN_CAP);

  return { jwtSecret, webOrigin, port, simSpeed, internalApiKey, genieDailyTurnCap, evalDailyTurnCap };
}

/** Loads .env (values already set win) and validates it. */
export function loadConfig(): Config {
  loadEnv();
  return parseConfig(process.env);
}
