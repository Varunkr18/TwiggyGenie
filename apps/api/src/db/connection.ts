import type { PoolConfig } from "pg";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);
const DB_URL_PATTERN = /postgres(?:ql)?:\/\/[^\s'"`]+/gi;

/** Replaces any connection string inside a message with <db-url>. */
export function redact(text: string): string {
  return text.replace(DB_URL_PATTERN, "<db-url>");
}

/** An error message that is safe to log: connection strings removed. */
export function safeErrorMessage(err: unknown): string {
  if (err instanceof Error) {
    const code = (err as { code?: unknown }).code;
    return redact(
      `${typeof code === "string" ? `${code}: ` : ""}${err.message}`,
    );
  }
  return redact(String(err));
}

const CONNECTION_CODES = new Set([
  "ECONNRESET",
  "ECONNREFUSED",
  "ECONNABORTED",
  "ETIMEDOUT",
  "EPIPE",
  "ENOTFOUND",
  "EAI_AGAIN",
  "57P01", // admin_shutdown: the server (or a pooler) ended the session
  "57P02", // crash_shutdown
  "57P03", // cannot_connect_now
]);
const CONNECTION_MESSAGES =
  /connection terminated|connection error|not queryable|timeout exceeded when trying to connect|server closed the connection/i;

/**
 * True when an error means the database connection dropped or could not be made (so a retry on a fresh
 * connection can work), not that a query was wrong. Looks through `cause`: drizzle wraps pg errors.
 */
export function isConnectionError(err: unknown): boolean {
  for (let e: unknown = err, depth = 0; e instanceof Error && depth < 4; depth += 1) {
    const code = (e as { code?: unknown }).code;
    if (typeof code === "string" && (CONNECTION_CODES.has(code) || code.startsWith("08")))
      return true;
    // A drizzle wrapper's message holds the SQL and its bind params (user text): judge it by its cause only.
    if (e.name !== "DrizzleQueryError" && CONNECTION_MESSAGES.test(e.message)) return true;
    e = (e as { cause?: unknown }).cause;
  }
  return false;
}

/** Parses a database URL without ever echoing it (URL errors include the input). */
export function parseDbUrl(raw: string, name = "database URL"): URL {
  try {
    return new URL(raw);
  } catch {
    throw new Error(`${name} is not a valid postgres:// URL`);
  }
}

function isLocal(url: URL): boolean {
  return LOCAL_HOSTS.has(url.hostname);
}

/**
 * pg Pool settings for a database URL.
 * - Local hosts (CI service container, a local Postgres): no TLS.
 * - Remote hosts (Neon): verified TLS and SCRAM channel binding. pg 8 treats sslmode=require as
 *   verify-full but warns that pg 9 will stop verifying, so we ask for verify-full explicitly.
 *   pg ignores the channel_binding URL parameter; binding is enabled with enableChannelBinding.
 */
export function poolConfigFor(raw: string, extra: PoolConfig = {}): PoolConfig {
  const url = parseDbUrl(raw);
  if (isLocal(url)) {
    url.searchParams.delete("sslmode");
    return { ...extra, connectionString: url.toString(), ssl: false };
  }
  const mode = url.searchParams.get("sslmode");
  if (mode !== "disable" && mode !== "verify-full")
    url.searchParams.set("sslmode", "verify-full");
  return {
    connectionTimeoutMillis: 15_000,
    ...extra,
    connectionString: url.toString(),
    enableChannelBinding: mode !== "disable",
  };
}

/** host:port/database with Neon's "-pooler" suffix removed: two URLs with the same key hit the same database. */
export function databaseKey(raw: string): string {
  const url = parseDbUrl(raw);
  const host = url.hostname.replace(/-pooler(?=\.)/, "");
  return `${host}:${url.port || "5432"}${url.pathname}`;
}

/** Neon's direct (unpooled) URL for a pooled one; other URLs are returned unchanged. */
export function directUrl(raw: string): string {
  const url = parseDbUrl(raw);
  if (url.hostname.endsWith(".neon.tech"))
    url.hostname = url.hostname.replace(/-pooler(?=\.)/, "");
  return url.toString();
}
