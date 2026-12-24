import { describe, expect, it } from "vitest";
import { dietSchema } from "./index.ts";

describe("dietSchema", () => {
  it("accepts every diet in the contract", () => {
    for (const diet of ["veg", "jain", "eggetarian", "nonveg"]) {
      expect(dietSchema.parse(diet)).toBe(diet);
    }
  });

  it("rejects an unknown diet", () => {
    expect(dietSchema.safeParse("vegan").success).toBe(false);
  });
});
