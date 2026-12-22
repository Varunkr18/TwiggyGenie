import { createMCPClient } from "@ai-sdk/mcp";
import { dietSchema } from "@twiggy/shared";
import { describe, expect, it } from "vitest";

describe("agent package wiring", () => {
  it("resolves the MCP client from @ai-sdk/mcp", () => {
    expect(typeof createMCPClient).toBe("function");
  });

  it("can use schemas from @twiggy/shared", () => {
    expect(dietSchema.safeParse("jain").success).toBe(true);
  });
});
