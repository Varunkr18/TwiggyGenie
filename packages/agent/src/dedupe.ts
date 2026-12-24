// Drops a paragraph the model already wrote earlier in the same turn. Cause (M10b): in a multi-step turn the model
// sometimes writes its answer, calls one more tool in the same step, then writes the same paragraph again in the
// next step. The web shows the text of every step, so the user saw it twice.
// Streaming stays live: text passes through at once unless it could still be the start of an earlier paragraph;
// only then is it held until the paragraph ends (dropped if it is a repeat, released otherwise).
import type { TextStreamPart, ToolSet } from "ai";

const norm = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();

export class ParagraphDeduper {
  private readonly seen = new Set<string>();
  private cur = "";
  private passing = false;

  private couldRepeat(): boolean {
    const n = norm(this.cur);
    if (!n) return true; // only whitespace so far: hold it
    for (const s of this.seen) if (s.startsWith(n)) return true;
    return false;
  }

  private finishParagraph(): string {
    const body = norm(this.cur);
    const out = this.passing || (body && this.seen.has(body)) ? "" : this.cur;
    if (body) this.seen.add(body);
    this.cur = "";
    this.passing = false;
    return out;
  }

  /** Feeds a text delta; returns the text to emit now. */
  push(delta: string): string {
    let out = "";
    for (const ch of delta) {
      this.cur += ch;
      if (this.passing) out += ch;
      if (this.cur.endsWith("\n\n")) out += this.finishParagraph();
      else if (!this.passing && !this.couldRepeat()) {
        this.passing = true;
        out += this.cur;
      }
    }
    return out;
  }

  /** Ends the current text part; returns any held text that is not a repeat. */
  end(): string {
    return this.finishParagraph();
  }
}

/** Removes repeated paragraphs from all text in one turn (every step). */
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
