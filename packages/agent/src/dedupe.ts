// Drops a sentence or line the model already wrote earlier in the same turn. Cause (M10b, eval v0/v1): in a
// multi-step turn the model writes a sentence ("Delhi mein chicken biryani nahi mili."), calls one more tool, then
// writes the same sentence again, or repeats a whole block with only a line break between. The web shows the text
// of every step, so the user saw it twice.
// Unit = one sentence (ends with . ! ? । and a space) or one line. A unit is dropped when it is an exact repeat
// (2+ words, case, punctuation and spacing ignored) or a near copy (6+ words, word-set Jaccard >= 0.85; list and ₹
// lines are only dropped when exact, so two different dishes in a list both stay).
// Streaming: the first sentence of the turn passes through at once (first-token latency unchanged); after that each
// sentence is held until it ends (a few tokens), then released or dropped.
import type { TextStreamPart, ToolSet } from "ai";

const wordsOf = (s: string) => s.toLowerCase().normalize("NFKC").match(/[\p{L}\p{N}]+/gu) ?? [];
const isListOrPrice = (s: string) => /^([-*•]|\d+[.)])\s/.test(s) || s.includes("₹");
const NEAR = 0.85;

function jaccard(a: Set<string>, b: Set<string>): number {
  let inter = 0;
  for (const w of a) if (b.has(w)) inter++;
  return inter / (a.size + b.size - inter);
}

export class ParagraphDeduper {
  private readonly seenKeys = new Set<string>();
  private readonly seenSets: Set<string>[] = [];
  private seg = "";
  private live = false;
  private lastOut = "";

  private isRepeat(body: string): boolean {
    const words = wordsOf(body);
    if (words.length >= 2 && this.seenKeys.has(words.join(" "))) return true;
    if (words.length < 6 || isListOrPrice(body)) return false;
    const set = new Set(words);
    return this.seenSets.some((s) => s.size >= 6 && jaccard(set, s) >= NEAR);
  }

  private remember(body: string): void {
    const words = wordsOf(body);
    if (!words.length) return;
    this.seenKeys.add(words.join(" "));
    if (!isListOrPrice(body)) this.seenSets.push(new Set(words));
  }

  private emit(text: string): string {
    // Never more than one blank line in a row (dropped lines leave their line breaks behind).
    let out = text;
    while (out.startsWith("\n") && /\n\n$/.test(this.lastOut)) out = out.slice(1);
    if (out) this.lastOut = (this.lastOut + out).slice(-2);
    return out;
  }

  /** Ends the current unit: returns what to emit for it. */
  private finishUnit(): string {
    const seg = this.seg;
    const wasLive = this.live;
    this.seg = "";
    this.live = false;
    const body = seg.trim();
    if (wasLive) {
      this.remember(body);
      return "";
    }
    if (!body) return this.emit(seg);
    if (this.isRepeat(body)) return seg.endsWith("\n") && !this.lastOut.endsWith("\n") ? this.emit("\n") : "";
    this.remember(body);
    return this.emit(seg);
  }

  /** Feeds a text delta; returns the text to emit now. */
  push(delta: string): string {
    let out = "";
    for (const ch of delta) {
      if (!this.seg && !this.live && this.seenKeys.size === 0 && ch.trim()) this.live = true;
      this.seg += ch;
      if (this.live) out += this.emit(ch);
      const boundary = ch === "\n" || (/\s/.test(ch) && /\p{L}[^\n]*[.!?।]["')\]*_]*\s$/u.test(this.seg));
      if (boundary) out += this.finishUnit();
    }
    return out;
  }

  /** Ends the current text part; returns any held text that is not a repeat. */
  end(): string {
    return this.finishUnit();
  }
}

/** Removes repeated sentences and lines from all text in one turn (every step). */
export function dedupeParagraphs(text: string): string {
  const d = new ParagraphDeduper();
  return (d.push(text) + d.end()).trim();
}

/** streamText transform: one deduper per turn, across all steps and text parts. */
export const dedupeTransform =
  <TOOLS extends ToolSet>() =>
  () => {
    const d = new ParagraphDeduper();
    return new TransformStream<TextStreamPart<TOOLS>, TextStreamPart<TOOLS>>({
      transform(chunk, controller) {
        if (chunk.type === "text-delta") {
          const text = d.push(chunk.text);
          if (text) controller.enqueue({ ...chunk, text });
          return;
        }
        if (chunk.type === "text-end") {
          const rest = d.end();
          if (rest) controller.enqueue({ type: "text-delta", id: chunk.id, text: rest } as TextStreamPart<TOOLS>);
        }
        controller.enqueue(chunk);
      },
    });
  };
