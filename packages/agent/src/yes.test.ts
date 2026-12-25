import { describe, expect, it } from "vitest";
import { isExplicitYes } from "./yes.ts";

describe("isExplicitYes", () => {
  it.each([
    "yes",
    "Yes!",
    "y",
    "yeah",
    "ok",
    "Okay.",
    "confirm",
    "place it",
    "Yes, place it",
    "go ahead",
    "order it",
    "haan",
    "ha",
    "haan ji",
    "theek hai",
    "kar do",
    "haan ji, kar do",
    "order kar do",
    "haan, order kar do",
    "done",
    "ok go ahead please",
    "  YES  ",
    "yes 👍",
    "हाँ",
    "हां जी",
    "जी हाँ, ऑर्डर कर दो।",
    "ठीक है",
  ])("%s → yes", (text) => {
    expect(isExplicitYes(text)).toBe(true);
  });

  it.each([
    "",
    "no",
    "nahi",
    "yes but make it two",
    "ok and add a coke",
    "maybe",
    "what's the total?",
    "yesterday",
    "okay so what about paneer",
    "don't place it",
    "not yet",
    "please",
    "ji",
    "do kar do",
    "order mat karo",
    "mat kar do",
    "abhi nahi",
    "ruko",
    "cancel kar do",
    "nahi yaar",
    "नहीं",
    "नहीं, कर दो",
    "मत कर दो",
    "जी",
    "हाँ पर दो और जोड़ दो",
    "मत करो",
    "ऑर्डर मत करो",
    "रुको",
    "अभी नहीं",
    "हाँ लेकिन दो कर दो",
    "हाँ, और एक लस्सी जोड़ दो",
    "kuch spicy chahiye 300 ke andar",
    "yes yes yes yes yes yes yes yes yes yes yes yes yes",
  ])("%s → not a yes", (text) => {
    expect(isExplicitYes(text)).toBe(false);
  });
});
