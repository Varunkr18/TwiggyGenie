import { createHash, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import type { Request } from "express";
import { ipKeyGenerator } from "express-rate-limit";

/** Headers the Genie web server (BFF) sends so per-visitor rate limits still work behind it. */
export const CLIENT_IP_HEADER = "x-twiggy-client-ip";
export const INTERNAL_KEY_HEADER = "x-twiggy-internal-key";

/** Constant-time string compare (hashing first makes the lengths equal). */
export function safeEqual(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

/**
 * The IP a rate limit should count. X-Twiggy-Client-IP is used ONLY when X-Twiggy-Internal-Key matches
 * INTERNAL_API_KEY (and that key is set) and the value is a real IP address. Otherwise the request's own IP.
 */
export function rateLimitIp(req: Request, internalApiKey?: string): string {
  const own = req.ip ?? req.socket.remoteAddress ?? "unknown";
  if (!internalApiKey) return own;
  const key = req.get(INTERNAL_KEY_HEADER);
  if (!key || !safeEqual(key, internalApiKey)) return own;
  const forwarded = req.get(CLIENT_IP_HEADER)?.trim();
  return forwarded && isIP(forwarded) ? forwarded : own;
}

/** express-rate-limit key: IPv6 addresses are grouped by /56 subnet (the library default). */
export function rateLimitKey(req: Request, internalApiKey?: string): string {
  return ipKeyGenerator(rateLimitIp(req, internalApiKey));
}
