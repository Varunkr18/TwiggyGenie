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

  it("keeps a paragraph that only starts like an earlier one", () => {
    const longer = `${para} Or the Paneer Roll — ₹180.`;
    expect(stream([para, longer])).toEqual([para, longer]);
  });

  it("streams new text at once (not held to the paragraph end)", () => {
    const d = new ParagraphDeduper();
    d.push("Here you go.");
    d.end();
    expect(d.push("Something")).toBe("Something");
  });

  it("holds text that could still be a repeat, then releases it when it turns out new", () => {
    const d = new ParagraphDeduper();
    d.push("Here you go.");
    d.end();
    expect(d.push("Here")).toBe("");
    expect(d.push(" you are")).toBe("Here you are");
  });

  it("leaves text without repeats unchanged", () => {
    const text = "One.\n\nTwo.\n\nThree.";
    expect(dedupeParagraphs(text)).toBe(text);
  });
});
