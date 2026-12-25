import { describe, expect, it } from "vitest";
import { cartHint, contextBlock, shortOrderId, SYSTEM_PROMPT } from "./prompt.ts";

const item = (name: string, dish_id: string, qty: number) => ({ name, dish_id, qty, unit_price: 100, line_total: qty * 100 });

describe("cartHint", () => {
  it("names the single item with its dish id and quantity", () => {
    expect(cartHint({ items: [item("Paneer Tikka", "D0042", 1)] })).toBe(
      "Cart has one item: Paneer Tikka (D0042), qty 1.",
    );
  });
  it("says the cart is empty for no items, a null cart or a missing list", () => {
    expect(cartHint({ items: [] })).toBe("Cart is empty.");
    expect(cartHint(null)).toBe("Cart is empty.");
    expect(cartHint({})).toBe("Cart is empty.");
  });
  it("asks for the dish name when there are 2+ items", () => {
    expect(cartHint({ items: [item("A", "D0001", 1), item("B", "D0002", 2)] })).toMatch(/^Cart has 2 items/);
  });
});

describe("contextBlock", () => {
  it("states the reply language (English unless told otherwise)", () => {
    const now = new Date("2026-12-24T07:00:00Z");
    expect(contextBlock({ cart: null, now })).toContain("REPLY LANGUAGE: English");
    expect(contextBlock({ cart: null, now, replyLanguage: "Hinglish" })).toContain("REPLY LANGUAGE: Hinglish");
  });

  it("puts the cart hint before the raw cart", () => {
    const block = contextBlock({ cart: { items: [item("Dosa", "D0007", 3)] }, now: new Date("2026-12-24T07:00:00Z") });
    expect(block).toContain("CART HINT: Cart has one item: Dosa (D0007), qty 3.");
    expect(block.indexOf("CART HINT")).toBeLessThan(block.indexOf("Cart and profile"));
  });
});

describe("shortOrderId", () => {
  it("is # plus the first 6 characters in capitals", () => {
    expect(shortOrderId("3a3289f1-0c2b-4e5f-9a1b-123456789abc")).toBe("#3A3289");
  });
  it("skips separators in short ids", () => {
    expect(shortOrderId("ab-12-cd-34")).toBe("#AB12CD");
  });
});

describe("SYSTEM_PROMPT", () => {
  it("has no per-turn values (stable cached prefix) and keeps the gate rules", () => {
    expect(SYSTEM_PROMPT).not.toMatch(/CART HINT: Cart|Time in India/);
    expect(SYSTEM_PROMPT).toContain("Call place_order only after the user says yes");
    expect(SYSTEM_PROMPT).toContain("Do NOT preview yet");
  });
});

describe("SYSTEM_PROMPT: restaurant ids (eval v3 #6)", () => {
  it("the named-restaurant example searches first and passes the R… id to get_menu, never a name", () => {
    const example = SYSTEM_PROMPT.slice(SYSTEM_PROMPT.indexOf("order anything from <restaurant>"));
    expect(example.indexOf("search_restaurants")).toBeGreaterThan(-1);
    expect(example.indexOf("search_restaurants")).toBeLessThan(example.indexOf("get_menu"));
    expect(example).toContain("the R… id from that search, never the restaurant's name");
    expect(example).toContain("name the closest ones from the results");
  });
});

describe("SYSTEM_PROMPT (M10b)", () => {
  it("treats opening hours as information: only is_open=false blocks", () => {
    expect(SYSTEM_PROMPT).toContain("ONLY is_open=false blocks ordering");
    expect(SYSTEM_PROMPT).toMatch(/Never refuse or warn it may not deliver/);
    expect(SYSTEM_PROMPT).not.toMatch(/blocked \(allergy, diet, budget, closed\)/);
  });
  it("keeps text in step with the dish cards and forbids repeats", () => {
    expect(SYSTEM_PROMPT).toContain("lead-in that names no dish");
    expect(SYSTEM_PROMPT).toContain("Never name a dish that is not in this turn's results");
    expect(SYSTEM_PROMPT).toContain("Never repeat a paragraph");
  });
});

