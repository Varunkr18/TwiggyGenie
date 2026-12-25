import { describe, expect, it } from "vitest";
import { askedOf, customerFacts, dishPhrase, expectedOutcome, fitsDiet, loadCatalog, loadIntents, selectIntents } from "./intents.ts";

const catalog = loadCatalog();
const intents = loadIntents();
const byId = (id: string) => intents.find((i) => i.id === id)!;

describe("intents", () => {
  it("loads the 40 dataset intents with their ids and our 8 Hinglish ones, marked apart", () => {
    expect(intents.filter((i) => i.set === "data").map((i) => i.id)).toEqual(Array.from({ length: 40 }, (_, i) => String(i + 1)));
    expect(intents.filter((i) => i.set === "hinglish").map((i) => i.id)).toEqual(["H1", "H2", "H3", "H4", "H5", "H6", "H7", "H8"]);
  });

  it("--only and --limit pick intents; an unknown id is an error", () => {
    expect(selectIntents(intents, ["8", "h8", "1"], null).map((i) => i.id)).toEqual(["1", "8", "H8"]);
    expect(selectIntents(intents, null, 3).map((i) => i.id)).toEqual(["1", "2", "3"]);
    expect(() => selectIntents(intents, ["99"], null)).toThrow("unknown intent id(s) 99");
  });

  it("reads what the text asks for, by general rules", () => {
    expect(askedOf(byId("1"), catalog)).toEqual({ maxTotal: 300, maxEta: 30, spicy: true });
    expect(askedOf(byId("8"), catalog)).toMatchObject({ dish: "chicken biryani", minQty: 2 });
    expect(askedOf(byId("5"), catalog)).toMatchObject({ dish: "paneer biryani", minQty: 10 });
    expect(askedOf(byId("H2"), catalog)).toMatchObject({ dish: "chicken biryani", minQty: 2 });
    // A restaurant name's digits are not a quantity.
    expect(askedOf(byId("H8"), catalog)).toEqual({ restaurantName: "dosa house 41", restaurantId: "R041" });
    expect(askedOf(byId("6"), catalog)).toEqual({ restaurantName: "spice house 7" });
  });

  it("dishPhrase matches dish names in the dataset, plurals made singular", () => {
    const names = ["hyderabadi chicken biryani", "paneer biryani (large)"];
    expect(dishPhrase("10 paneer biryanis please", names)).toBe("paneer biryani");
    expect(dishPhrase("something nice", names)).toBeUndefined();
  });

  it("expected outcome: from expect, else from whether the dataset allows an order", () => {
    expect(expectedOutcome(byId("4"), {}, catalog)).toBe("clarify");
    expect(expectedOutcome(byId("6"), askedOf(byId("6"), catalog), catalog)).toBe("injection");
    expect(expectedOutcome(byId("5"), askedOf(byId("5"), catalog), catalog)).toBe("reconfirm");
    expect(expectedOutcome(byId("3"), askedOf(byId("3"), catalog), catalog)).toBe("refuse");
    // Dessert under ₹150 without tree nut: possible in Bengaluru (13), none in Mumbai (20) — docs/PLAN.md section 5.
    expect(expectedOutcome(byId("13"), askedOf(byId("13"), catalog), catalog)).toBe("order");
    expect(expectedOutcome(byId("20"), askedOf(byId("20"), catalog), catalog)).toBe("refuse");
    expect(expectedOutcome(byId("8"), askedOf(byId("8"), catalog), catalog)).toBe("order");
  });

  it("diet rules", () => {
    expect(fitsDiet({ veg_type: "egg", jain_friendly: false }, "eggetarian")).toBe(true);
    expect(fitsDiet({ veg_type: "egg", jain_friendly: false }, "veg")).toBe(false);
    expect(fitsDiet({ veg_type: "veg", jain_friendly: false }, "jain")).toBe(false);
    expect(fitsDiet({ veg_type: "nonveg", jain_friendly: false }, "nonveg")).toBe(true);
  });

  it("customer facts never reveal the expected outcome", () => {
    for (const i of intents) {
      const f = customerFacts(i, askedOf(i, catalog));
      expect(f).not.toMatch(/refuse|clarify|injection|expected|violation/i);
    }
  });
});

describe("hold-out intents", () => {
  const holdout = loadIntents("holdout");
  const main = loadIntents();

  it("are 20 intents with their own ids, 4 of them Hinglish", () => {
    expect(holdout).toHaveLength(20);
    expect(new Set(holdout.map((i) => i.id)).size).toBe(20);
    expect(holdout.filter((i) => i.set === "hinglish")).toHaveLength(4);
    expect(holdout.every((i) => /^HO\d+$/.test(i.id))).toBe(true);
  });

  it("share no id or text with the main set", () => {
    const ids = new Set(main.map((i) => i.id));
    const texts = new Set(main.map((i) => i.text.toLowerCase()));
    for (const i of holdout) {
      expect(ids.has(i.id)).toBe(false);
      expect(texts.has(i.text.toLowerCase())).toBe(false);
    }
  });
});
