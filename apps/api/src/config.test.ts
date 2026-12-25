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
      simSpeed: 1,
      genieDailyTurnCap: 60,
      evalDailyTurnCap: 400,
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

  it("reads SIM_SPEED and refuses a bad one", () => {
    expect(
      parseConfig({ JWT_SECRET: "s".repeat(32), SIM_SPEED: "10" }).simSpeed,
    ).toBe(10);
    for (const bad of ["0", "-1", "abc", "5000"])
      expect(() =>
        parseConfig({ JWT_SECRET: "s".repeat(32), SIM_SPEED: bad }),
      ).toThrow("SIM_SPEED");
  });

  it("reads INTERNAL_API_KEY (optional) and refuses a short one", () => {
    const base = { JWT_SECRET: "s".repeat(32) };
    expect(parseConfig(base).internalApiKey).toBeUndefined();
    expect(
      parseConfig({ ...base, INTERNAL_API_KEY: "k".repeat(32) }).internalApiKey,
    ).toBe("k".repeat(32));
    expect(() => parseConfig({ ...base, INTERNAL_API_KEY: "short" })).toThrow(
      "INTERNAL_API_KEY",
    );
  });

  it("reads both daily turn caps and refuses bad ones, naming the variable", () => {
    const base = { JWT_SECRET: "s".repeat(32) };
    const c = parseConfig({ ...base, GENIE_DAILY_TURN_CAP: "70", EVAL_DAILY_TURN_CAP: "500" });
    expect(c.genieDailyTurnCap).toBe(70);
    expect(c.evalDailyTurnCap).toBe(500);
    for (const bad of ["-1", "2.5", "abc", "100001"]) {
      expect(() => parseConfig({ ...base, GENIE_DAILY_TURN_CAP: bad })).toThrow("GENIE_DAILY_TURN_CAP");
      expect(() => parseConfig({ ...base, EVAL_DAILY_TURN_CAP: bad })).toThrow("EVAL_DAILY_TURN_CAP");
    }
  });
});
