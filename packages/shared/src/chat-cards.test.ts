import { describe, expect, it } from "vitest";
import { orderByMention } from "./chat-cards.ts";

const dishes = ["Veg Thali", "Paneer Roll", "Masala Dosa", "Idli Sambar", "Lemon Rice", "Curd Rice", "Veg Pulao"].map(
  (name) => ({ name }),
);
const names = (ds: { name: string }[]) => ds.map((d) => d.name);

describe("orderByMention", () => {
  it("puts dishes the text names first, in the text's order", () => {
    const text = "Try 1. Veg Pulao — ₹150 2. Masala Dosa — ₹120.";
    expect(names(orderByMention(dishes, text)).slice(0, 3)).toEqual(["Veg Pulao", "Masala Dosa", "Veg Thali"]);
  });
  it("keeps the original order when the text names no dish", () => {
    expect(names(orderByMention(dishes, "Here are some picks!"))).toEqual(names(dishes));
  });
  it("matches whole names only, ignoring case and punctuation", () => {
    expect(names(orderByMention(dishes, "the **curd rice**, please"))[0]).toBe("Curd Rice");
    expect(names(orderByMention(dishes, "rice dishes"))).toEqual(names(dishes));
  });
});
