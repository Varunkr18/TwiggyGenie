import { describe, expect, it } from "vitest";
import { SPEECH_MAX_CHARS, speechText } from "./speech-text.ts";

describe("speechText", () => {
  it("keeps plain words as they are", () => {
    expect(speechText("Done! 2 Masala Dosa in your cart. Anything else?")).toBe(
      "Done! 2 Masala Dosa in your cart. Anything else?",
    );
  });

  it("removes markdown marks but keeps the words", () => {
    expect(speechText("**Great pick!** Here is _a_ list:\n- Masala Dosa\n- Idli\n\n# Heading\n> quote")).toBe(
      "Great pick! Here is a list: Masala Dosa. Idli. Heading. quote",
    );
  });

  it("reads a link by its text and drops bare urls, images and code", () => {
    expect(speechText("See [the menu](https://x.test/m) or https://x.test/y ![pic](a.png) `code`")).toBe(
      "See the menu or code",
    );
    expect(speechText("before\n```js\nconst a = 1;\n```\nafter")).toBe("before. after");
  });

  it("drops emoji", () => {
    expect(speechText("Enjoy your meal 😊🍛")).toBe("Enjoy your meal");
    expect(speechText("🌶️ Spicy picks 👨‍👩‍👧")).toBe("Spicy picks");
  });

  it("never reads order ids or dataset ids", () => {
    expect(speechText("Order #AB12CD is placed! It should reach you in about 30 minutes.")).toBe(
      "Order is placed! It should reach you in about 30 minutes.",
    );
    expect(speechText("Masala Dosa (D0001) from Udupi Bhavan (R001) is ready")).toBe(
      "Masala Dosa from Udupi Bhavan is ready",
    );
    expect(speechText("id 3f2b8c1e-1a2b-4c3d-8e9f-0a1b2c3d4e5f was used")).toBe("id was used");
  });

  it("says rupees and drops the quantity sign", () => {
    expect(speechText("You have 2 × Masala Dosa, ₹360 in total.")).toBe("You have 2 Masala Dosa, 360 rupees in total.");
    expect(speechText("It costs ₹1,250.50 now")).toBe("It costs 1,250.50 rupees now");
  });

  it("turns tables into short phrases and skips the separator row", () => {
    const out = speechText("| Dish | Price |\n|---|---|\n| Dosa | ₹90 |");
    expect(out).not.toMatch(/[|-]{2}/);
    expect(out).toContain("Dosa");
    expect(out).toContain("90 rupees");
  });

  it("returns an empty string when nothing is left to say", () => {
    expect(speechText("")).toBe("");
    expect(speechText("😊")).toBe("");
    expect(speechText("#AB12CD")).toBe("");
  });

  it("cuts a long reply at a sentence end", () => {
    const sentence = "This is one sentence of the reply. ";
    const out = speechText(sentence.repeat(40));
    expect(out.length).toBeLessThanOrEqual(SPEECH_MAX_CHARS);
    expect(out.endsWith(".")).toBe(true);
  });

  it("cuts one very long sentence at a word with an ellipsis", () => {
    const out = speechText("word ".repeat(300));
    expect(out.length).toBeLessThanOrEqual(SPEECH_MAX_CHARS + 1);
    expect(out.endsWith("…")).toBe(true);
  });
});
