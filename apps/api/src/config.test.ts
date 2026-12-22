import { describe, expect, it } from "vitest";
import { parseConfig } from "./config.js";

describe("parseConfig", () => {
  it("refuses a missing JWT_SECRET", () => {
    expect(() => parseConfig({})).toThrow("JWT_SECRET is not set");
  });

  it("refuses a JWT_SECRET under 32 characters without echoing it", () => {
    const secret = "s".repeat(31);
    let message = "";
    try {
      parseConfig({ JWT_SECRET: secret });
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).toBe("JWT_SECRET must be at least 32 characters.");
    expect(message).not.toContain(secret);
  });

  it("accepts 32 characters and defaults the rest", () => {
    expect(parseConfig({ JWT_SECRET: "s".repeat(32) })).toEqual({
      jwtSecret: "s".repeat(32),
      webOrigin: "http://localhost:3000",
      port: 4000,
    });
  });

  it("strips a trailing slash from WEB_ORIGIN and reads PORT", () => {
    const c = parseConfig({
      JWT_SECRET: "s".repeat(32),
      WEB_ORIGIN: "https://genie.example/",
      PORT: "5050",
    });
    expect(c.webOrigin).toBe("https://genie.example");
    expect(c.port).toBe(5050);
  });

  it("refuses a bad PORT", () => {
    expect(() =>
      parseConfig({ JWT_SECRET: "s".repeat(32), PORT: "abc" }),
    ).toThrow("PORT");
  });
});
