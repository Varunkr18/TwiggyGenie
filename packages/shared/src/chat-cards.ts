// Genie's dish cards and its words must agree (M10b): when the reply names dishes, those dishes come first in the
// cards, in the order the reply names them, so the visible cards always include what the text talks about.

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Dishes named in `text` first (by where the text names them), then the rest in their original order. */
export function orderByMention<T extends { name: string }>(dishes: readonly T[], text: string): T[] {
  const t = ` ${norm(text)} `;
  const at = dishes.map((d, i) => {
    const name = norm(d.name);
    const pos = name ? t.indexOf(` ${name} `) : -1;
    return { d, i, pos: pos < 0 ? Infinity : pos };
  });
  return at.sort((a, b) => a.pos - b.pos || a.i - b.i).map((x) => x.d);
}
