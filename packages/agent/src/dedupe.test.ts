import { describe, expect, it } from "vitest";
import { dedupeParagraphs, ParagraphDeduper } from "./dedupe.ts";

/** Feeds the text in small deltas, like a model stream, across several text parts. */
function stream(parts: string[], size = 3): string[] {
  const d = new ParagraphDeduper();
  return parts.map((text) => {
    let out = "";
    for (let i = 0; i < text.length; i += size) out += d.push(text.slice(i, i + size));
    return out + d.end();
  });
}

describe("ParagraphDeduper", () => {
  const para = "These are safe for you: 1. Veg Thali — Annapurna — ₹220. Want one?";

  it("drops a paragraph repeated in the next step (the M10b bug)", () => {
    expect(stream([`Sure, let me look.\n\n${para}`, para])).toEqual([`Sure, let me look.\n\n${para}`, ""]);
  });

  it("drops a repeat inside one text part, separator included", () => {
    expect(dedupeParagraphs(`${para}\n\n${para}`)).toBe(para);
  });

  it("ignores case and whitespace differences", () => {
    expect(stream([para, `  ${para.toUpperCase().replace(/ /g, "  ")} `])[1]).toBe("");
  });

  it("keeps only the new sentence of a paragraph that repeats an earlier one and adds to it", () => {
    const longer = `${para} Or the Paneer Roll — ₹180.`;
    expect(stream([para, longer])).toEqual([para, "Or the Paneer Roll — ₹180."]);
  });

  it("streams the first sentence of the turn at once", () => {
    const d = new ParagraphDeduper();
    expect(d.push("Some")).toBe("Some");
    expect(d.push("thing new")).toBe("thing new");
  });

  it("holds a later sentence until it ends, then releases it when it is new", () => {
    const d = new ParagraphDeduper();
    d.push("Here you go.");
    d.end();
    expect(d.push("Here you")).toBe("");
    expect(d.push(" are now. ")).toBe("Here you are now. ");
  });

  it("drops a sentence repeated in the next step (eval v1, intent 15)", () => {
    const out = stream([
      "Delhi mein chicken biryani nahi mili. Main broader options dekh raha hoon.",
      "Delhi mein chicken biryani nahi mili. Broader searches mein chicken kathi rolls mile.",
    ]);
    expect(out[1]).toBe("Broader searches mein chicken kathi rolls mile.");
  });

  it("drops a whole block repeated after a single line break (eval v1, intent 29)", () => {
    const block = "Sorry, nothing found. Closest options:\n1. Butter Chicken — Masala Kitchen 17 — ₹286\n2. Chicken Kathi Roll — Green Cafe 77 — ₹171\nWant one of these?";
    expect(dedupeParagraphs(`${block} \n${block}`)).toBe(block);
  });

  it("drops a near copy of a sentence", () => {
    const out = dedupeParagraphs(
      "Dosa House 41 ke menu mein Masala Dosa nahi dikh raha. Dosa House 41 ke menu mein Masala Dosa abhi nahi dikh raha.",
    );
    expect(out).toBe("Dosa House 41 ke menu mein Masala Dosa nahi dikh raha.");
  });

  it("keeps sentences that differ in the dish, and a sentence that adds to an earlier one", () => {
    const text =
      "Added 1 Masala Dosa from Dosa House 41. Added 1 Plain Dosa from Dosa House 41. No paneer biryani in Pune. No paneer biryani in Pune, so I can't place that exact order.";
    expect(dedupeParagraphs(text)).toBe(text);
  });

  it("keeps list lines that differ, even when they look alike", () => {
    const text = "Options:\n1. Jeera Rice — Chaat House 49 — ₹184\n2. Jeera Rice (Large) — Chaat House 49 — ₹184";
    expect(dedupeParagraphs(text)).toBe(text);
  });

  it("leaves text without repeats unchanged", () => {
    const text = "One.\n\nTwo.\n\nThree.";
    expect(dedupeParagraphs(text)).toBe(text);
  });
});
