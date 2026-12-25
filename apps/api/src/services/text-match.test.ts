import { describe, expect, it } from "vitest";
import { dishMatchLevel, parseQuery } from "./text-match.js";

describe("parseQuery: filters and filler written in the query", () => {
  it.each([
    ["veg dosa under 200", { terms: ["dosa"], vegOnly: true, maxPrice: 200 }],
    ["dosa below Rs 250", { terms: ["dosa"], maxPrice: 250 }],
    ["biryani up to ₹300", { terms: ["biryani"], maxPrice: 300 }],
    ["paneer 300 ke andar", { terms: ["paneer"], maxPrice: 300 }],
    ["biryani that arrives in 30 minutes", { terms: ["biryani"], maxEta: 30 }],
    ["pizza within 25 min", { terms: ["pizza"], maxEta: 25 }],
    ["something spicy under 300", { terms: [], minSpice: 3, maxPrice: 300 }],
    ["I want a dessert please", { terms: ["dessert"] }],
    ["non veg biryani", { terms: ["biryani"], nonvegOnly: true }],
    ["mithai", { terms: ["dessert"] }],
    ["ek paneer dish mangwa do", { terms: ["paneer"] }],
    ["not spicy paneer", { terms: ["paneer"], maxSpice: 1 }],
    ["chicken biryanis", { terms: ["chicken", "biryani"] }],
  ])("%s", (query, want) => {
    expect(parseQuery(query)).toMatchObject(want);
  });

  it("a number that follows no price or time word stays a term (restaurant names)", () => {
    expect(parseQuery("Spice House 7").terms).toEqual(["spice", "house", "7"]);
    expect(parseQuery("dosa co 25")).toMatchObject({ terms: ["dosa", "co", "25"] });
    expect(parseQuery("dosa co 25").maxPrice).toBeUndefined();
  });

  it("says what it read from the text", () => {
    expect(parseQuery("veg dosa under 200").applied).toEqual(["max_price 200", "veg_only"]);
  });
});

describe("dishMatchLevel", () => {
  it("3 exact dish name, 2 every word in the name, 1 name + cuisine, 0 none", () => {
    expect(dishMatchLevel(["masala", "dosa"], "Masala Dosa (Large)", "South Indian", false)).toBe(3);
    expect(dishMatchLevel(["masala", "dosa"], "Mysore Masala Dosa", "South Indian", false)).toBe(2);
    expect(dishMatchLevel(["dosa"], "Masala Dosa", "South Indian", false)).toBe(2);
    expect(dishMatchLevel(["dessert"], "Rasmalai", "Desserts", false)).toBe(1);
    expect(dishMatchLevel(["chinese", "noodl"], "Veg Hakka Noodles", "Chinese", false)).toBe(1);
    expect(dishMatchLevel(["dessert"], "Masala Dosa", "South Indian", false)).toBe(0);
    expect(dishMatchLevel([], "Masala Dosa", "South Indian", false)).toBe(0);
  });

  it("'veg thali' is an exact match for Veg Thali", () => {
    expect(dishMatchLevel(["thali"], "Veg Thali (Coastal)", "Seafood", true)).toBe(3);
    expect(dishMatchLevel(["thali"], "Veg Thali (Coastal)", "Seafood", false)).toBe(2);
  });
});
