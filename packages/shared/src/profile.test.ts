import { describe, expect, it } from "vitest";
import {
  normalizeAllergens,
  normalizeBudget,
  normalizeCity,
  normalizeDiet,
  normalizeProfileInput,
} from "./profile.js";

const value = <T>(f: { value: T } | { error: string } | undefined) =>
  f && "value" in f ? f.value : f;

describe("normalizeDiet", () => {
  it.each([
    ["Non-Veg", "nonveg"],
    ["non_veg", "nonveg"],
    ["nonveg", "nonveg"],
    ["non vegetarian", "nonveg"],
    ["NON-VEGETARIAN", "nonveg"],
    ["vegetarian", "veg"],
    [" VEG ", "veg"],
    ["pure veg", "veg"],
    ["Jain", "jain"],
    ["eggetarian", "eggetarian"],
    ["egg", "eggetarian"],
  ])("%s → %s", (input, out) => {
    expect(value(normalizeDiet(input))).toBe(out);
  });

  it.each(["vegan", "carnivore", 5, true])("rejects %s", (input) => {
    expect(normalizeDiet(input)).toEqual({
      error: "diet must be one of: veg, jain, eggetarian, nonveg",
    });
  });
});

describe("normalizeAllergens", () => {
  it.each([
    [
      ["Peanuts", "milk"],
      ["peanut", "dairy"],
    ],
    [["peanut", "groundnut"], ["peanut"]],
    [["tree nut"], ["tree_nut"]],
    [["Tree-Nuts"], ["tree_nut"]],
    [["tree_nut"], ["tree_nut"]],
    [["cashew", "almonds"], ["tree_nut"]],
    [["nuts"], ["peanut", "tree_nut"]],
    [["lactose", "Dairy"], ["dairy"]],
    [["wheat"], ["gluten"]],
    [["eggs"], ["egg"]],
    [["soya"], ["soy"]],
    [["prawn", "shrimp", "seafood", "shellfish"], ["shellfish"]],
    [
      ["Sesame", " mustard seeds "],
      ["sesame", "mustard_seeds"],
    ],
    [["", "  "], []],
    ["peanuts, milk", ["peanut", "dairy"]],
    [[], []],
  ])("%j → %j", (input, out) => {
    expect(value(normalizeAllergens(input))).toEqual(out);
  });

  it("missing or null → undefined (create mode turns that into [])", () => {
    expect(normalizeAllergens(undefined)).toBeUndefined();
    expect(normalizeAllergens(null)).toBeUndefined();
  });

  it("rejects non-strings, too many and too long", () => {
    expect(normalizeAllergens([1])).toHaveProperty("error");
    expect(
      normalizeAllergens(Array.from({ length: 21 }, (_, i) => `x${i}`)),
    ).toHaveProperty("error");
    expect(normalizeAllergens(["a".repeat(41)])).toHaveProperty("error");
  });
});

describe("normalizeCity", () => {
  it.each([
    ["bangalore", "Bengaluru"],
    ["Bengaluru", "Bengaluru"],
    ["Bombay", "Mumbai"],
    ["new delhi", "Delhi"],
    ["NEW  DELHI", "Delhi"],
    ["Madras", "Chennai"],
    ["poona", "Pune"],
    [" hyderabad ", "Hyderabad"],
  ])("%s → %s", (input, out) => {
    expect(value(normalizeCity(input))).toBe(out);
  });

  it("an unknown city lists the 6 valid cities", () => {
    expect(normalizeCity("Kolkata")).toEqual({
      error:
        "city must be one of: Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune",
    });
  });
});

describe("normalizeBudget", () => {
  it.each([
    [450, 450],
    ["450", 450],
    [" 800 ", 800],
    [1_000_000, 1_000_000],
  ])("%j → %d", (input, out) => {
    expect(value(normalizeBudget(input))).toBe(out);
  });

  it.each([undefined, null, ""])("%j is missing", (input) => {
    expect(normalizeBudget(input)).toBeUndefined();
  });

  it.each([0, -1, 2.5, "2.5", "abc", true, 1_000_001, Number.NaN, "-5"])(
    "rejects %j",
    (input) => {
      expect(normalizeBudget(input)).toHaveProperty("error");
    },
  );
});

describe("normalizeProfileInput (create)", () => {
  it("normalizes the judges' example", () => {
    expect(
      normalizeProfileInput(
        {
          diet: "Non-Veg",
          allergens: ["Peanuts", "milk"],
          city: "bangalore",
          budget: "450",
        },
        "create",
      ),
    ).toEqual({
      ok: true,
      value: {
        diet: "nonveg",
        allergens: ["peanut", "dairy"],
        city: "Bengaluru",
        budget: 450,
      },
    });
  });

  it("defaults budget to 500 and allergens to []", () => {
    const r = normalizeProfileInput({ diet: "veg", city: "Pune" }, "create");
    expect(r).toEqual({
      ok: true,
      value: { diet: "veg", city: "Pune", allergens: [], budget: 500 },
    });
  });

  it("requires diet and city, and lists every problem on one line", () => {
    const r = normalizeProfileInput({}, "create");
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.message).toContain("diet is required");
    expect(r.message).toContain(
      "Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune",
    );
    expect(r.message).not.toContain("\n");
  });

  it("treats a missing body as {}", () => {
    expect(normalizeProfileInput(undefined, "create").ok).toBe(false);
    expect(normalizeProfileInput([], "create")).toEqual({
      ok: false,
      message: "The request body must be a JSON object.",
    });
  });

  it("keeps lat/lng only as a pair in range", () => {
    const base = { diet: "veg", city: "Pune" };
    const ok = normalizeProfileInput(
      { ...base, lat: 18.5, lng: 73.8 },
      "create",
    );
    expect(ok.ok && ok.value.lat).toBe(18.5);
    expect(normalizeProfileInput({ ...base, lat: 18.5 }, "create").ok).toBe(
      false,
    );
    expect(
      normalizeProfileInput({ ...base, lat: 91, lng: 0 }, "create").ok,
    ).toBe(false);
    expect(
      normalizeProfileInput({ ...base, lat: "18", lng: "73" }, "create").ok,
    ).toBe(false);
  });

  it("ignores unknown keys", () => {
    const r = normalizeProfileInput(
      { diet: "jain", city: "Delhi", is_eval_user: true, user_id: "x" },
      "create",
    );
    expect(r.ok && Object.keys(r.value).sort()).toEqual([
      "allergens",
      "budget",
      "city",
      "diet",
    ]);
  });
});

describe("normalizeProfileInput (update)", () => {
  it("returns only the fields sent, with no defaults", () => {
    expect(
      normalizeProfileInput({ address_text: " Flat 4 " }, "update"),
    ).toEqual({ ok: true, value: { address_text: "Flat 4" } });
  });

  it("needs at least one field", () => {
    expect(normalizeProfileInput({}, "update").ok).toBe(false);
  });

  it("still validates what is sent", () => {
    expect(normalizeProfileInput({ budget: 0 }, "update").ok).toBe(false);
    expect(normalizeProfileInput({ city: "Paris" }, "update").ok).toBe(false);
  });
});
