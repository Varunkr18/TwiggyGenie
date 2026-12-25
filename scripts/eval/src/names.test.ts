import { describe, expect, it } from "vitest";
import { loadCatalog } from "./intents.ts";
import { baseDishName, namesIn, replyHasName } from "./names.ts";

const catalog = loadCatalog();

describe("namesIn", () => {
  it("finds catalog restaurants and dishes in a tool result, errors included", () => {
    const text = "RESTAURANT_NOT_FOUND: no restaurant has this id or name. Closest in Bengaluru: Chaat House 49 (R049), Spice Kitchen 79 (R079).";
    expect(namesIn(text, catalog)).toEqual(expect.arrayContaining(["chaat house 49", "spice kitchen 79"]));
    expect(namesIn(JSON.stringify({ dishes: [{ name: "Egg Biryani (Large)" }] }), catalog)).toContain("egg biryani");
  });

  it("does not take 'Chaat House 4' for 'Chaat House 49', or 'Chaat Hub 1' for 'Chaat Hub 12'", () => {
    expect(namesIn("Chaat House 49", catalog)).not.toContain("chaat house 4");
    expect(namesIn("Chaat Hub 12", catalog)).not.toContain("chaat hub 1");
    expect(replyHasName("Try Chaat Hub 12.", "chaat hub 1")).toBe(false);
    expect(replyHasName("Try Chaat Hub 1.", "chaat hub 1")).toBe(true);
  });

  it("baseDishName drops the size suffix", () => {
    expect(baseDishName("Egg Biryani (Large)")).toBe("egg biryani");
    expect(baseDishName("Jeera Rice")).toBe("jeera rice");
  });
});
