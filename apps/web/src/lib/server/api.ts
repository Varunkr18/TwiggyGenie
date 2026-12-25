// Server-only client for the Twiggy API (BFF). The browser never calls the API and never sees the token.
import "server-only";

export interface ApiResult<T = unknown> {
  ok: boolean;
  status: number;
  body: T;
}

/** The API's error body: every error has a code and a message telling the caller what to do next. */
export interface ApiError {
  code: string;
  message: string;
}

export function apiBaseUrl(): string {
  const url = process.env.TWIGGY_API_URL?.trim();
  if (!url)
    throw new Error(
      "TWIGGY_API_URL is not set. Add it to .env (see .env.example).",
    );
  return url.replace(/\/+$/, "");
}

/**
 * Calls the Twiggy API from the web server. With clientIp and INTERNAL_API_KEY set, it forwards the visitor's IP
 * so the API's per-IP signup/login limits count each visitor, not this server.
 */
export async function callApi<T = unknown>(
  path: string,
  init: {
    method?: "GET" | "POST" | "PUT" | "PATCH";
    body?: unknown;
    token?: string;
    clientIp?: string | null;
    /** Send INTERNAL_API_KEY even without a client IP (web-server-only endpoints: /api/demo/guest, /api/genie/turns). */
    isInternal?: boolean;
  } = {},
): Promise<ApiResult<T>> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (init.body !== undefined) headers["Content-Type"] = "application/json";
  if (init.token) headers.Authorization = `Bearer ${init.token}`;
  const key = process.env.INTERNAL_API_KEY?.trim();
  if (key && (init.clientIp || init.isInternal)) headers["X-Twiggy-Internal-Key"] = key;
  if (key && init.clientIp) headers["X-Twiggy-Client-IP"] = init.clientIp;
  let res: Response;
  try {
    res = await fetch(`${apiBaseUrl()}${path}`, {
      method: init.method ?? "GET",
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      cache: "no-store",
    });
  } catch {
    return {
      ok: false,
      status: 502,
      body: {
        code: "INTERNAL_ERROR",
        message: "Twiggy is not reachable right now. Try again in a moment.",
      } as T,
    };
  }
  const body = (await res.json().catch(() => ({
    code: "INTERNAL_ERROR",
    message: "Twiggy sent an unexpected answer. Try again in a moment.",
  }))) as T;
  return { ok: res.ok, status: res.status, body };
}

/** The visitor's IP from the platform's X-Forwarded-For (first entry), or null locally. */
export function clientIpOf(headers: Headers): string | null {
  const first = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return first || headers.get("x-real-ip")?.trim() || null;
}
