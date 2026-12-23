import type { Request } from "express";
import { describe, expect, it } from "vitest";
import { rateLimitIp, safeEqual } from "./client-key.js";

const KEY = "k".repeat(40);

function req(headers: Record<string, string>, ip = "10.0.0.1"): Request {
  const lower = Object.fromEntries(
    Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]),
  );
  return {
    ip,
    socket: { remoteAddress: ip },
    get: (name: string) => lower[name.toLowerCase()],
  } as unknown as Request;
}

describe("rateLimitIp", () => {
  it("uses the forwarded IP only with the right key", () => {
    const h = {
      "X-Twiggy-Internal-Key": KEY,
      "X-Twiggy-Client-IP": "203.0.113.5",
    };
    expect(rateLimitIp(req(h), KEY)).toBe("203.0.113.5");
    expect(rateLimitIp(req(h), undefined)).toBe("10.0.0.1");
    expect(
      rateLimitIp(req({ ...h, "X-Twiggy-Internal-Key": "nope" }), KEY),
    ).toBe("10.0.0.1");
    expect(rateLimitIp(req({ "X-Twiggy-Client-IP": "203.0.113.5" }), KEY)).toBe(
      "10.0.0.1",
    );
  });

  it("falls back to the request IP when the forwarded value is not an IP", () => {
    for (const bad of ["", "not-an-ip", "1.2.3.4, 5.6.7.8", "999.1.1.1"])
      expect(
        rateLimitIp(
          req({ "X-Twiggy-Internal-Key": KEY, "X-Twiggy-Client-IP": bad }),
          KEY,
        ),
      ).toBe("10.0.0.1");
  });

  it("accepts IPv6", () => {
    expect(
      rateLimitIp(
        req({
          "X-Twiggy-Internal-Key": KEY,
          "X-Twiggy-Client-IP": "2001:db8::1",
        }),
        KEY,
      ),
    ).toBe("2001:db8::1");
  });
});

describe("safeEqual", () => {
  it("compares strings of any length", () => {
    expect(safeEqual("abc", "abc")).toBe(true);
    expect(safeEqual("abc", "abcd")).toBe(false);
    expect(safeEqual("", "x")).toBe(false);
  });
});
