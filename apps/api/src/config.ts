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
  /** INTERNAL_API_KEY (optional): the shared key the Genie web server sends with the visitor IP. */
  internalApiKey?: string;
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

  return { jwtSecret, webOrigin, port, simSpeed, internalApiKey };
}

/** Loads .env (values already set win) and validates it. */
export function loadConfig(): Config {
  loadEnv();
  return parseConfig(process.env);
}
