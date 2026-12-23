// Search text matching (not a safety rule): word-prefix matching, plurals, spice words, closest names.

/** Lowercased alphanumeric words. */
export function words(text: string): string[] {
  return text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
}

/** "biryanis" → "biryani", "dosas" → "dosa", "dishes" → "dish" (words of 4+ letters only). */
export function singular(word: string): string {
  if (word.length < 4) return word;
  if (word.endsWith("es")) return word.slice(0, -2);
  if (word.endsWith("s")) return word.slice(0, -1);
  return word;
}

export interface ParsedQuery {
  /** Words to match (spice words removed, plurals stripped). */
  terms: string[];
  minSpice?: number;
  maxSpice?: number;
}

/** Spice words (PLAN section 7) become filters and are removed from the text match. */
export function parseQuery(query: string | undefined): ParsedQuery {
  const raw = words(query ?? "");
  const out: ParsedQuery = { terms: [] };
  for (let i = 0; i < raw.length; i += 1) {
    const w = raw[i]!;
    const next = raw[i + 1];
    if (
      (w === "not" || w === "non" || w === "less") &&
      (next === "spicy" || next === "spice")
    ) {
      // "not spicy" → mild. "less spicy" is relative to another dish: the caller passes max_spice.
      if (w !== "less") out.maxSpice = 1;
      i += 1;
    } else if (w === "spicy") out.minSpice = 3;
    else if (w === "mild") out.maxSpice = 1;
    else out.terms.push(singular(w));
  }
  return out;
}

/** Every term is the start of some word in the text ("chicken biryani" ⊂ "Hyderabadi Chicken Biryani"). */
export function matchesAll(terms: string[], textWords: string[]): boolean {
  return terms.every((t) => textWords.some((w) => w.startsWith(t)));
}

function bigrams(s: string): string[] {
  const t = s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const out: string[] = [];
  for (let i = 0; i < t.length - 1; i += 1) out.push(t.slice(i, i + 2));
  return out;
}

/** Dice coefficient on letter pairs, 0-1. */
export function similarity(a: string, b: string): number {
  const x = bigrams(a);
  const y = bigrams(b);
  if (x.length === 0 || y.length === 0) return 0;
  const counts = new Map<string, number>();
  for (const g of y) counts.set(g, (counts.get(g) ?? 0) + 1);
  let shared = 0;
  for (const g of x) {
    const n = counts.get(g) ?? 0;
    if (n > 0) {
      shared += 1;
      counts.set(g, n - 1);
    }
  }
  return (2 * shared) / (x.length + y.length);
}

/** The n names most similar to the query. */
export function closest<T extends { name: string }>(
  query: string,
  items: T[],
  n = 3,
): T[] {
  return [...items]
    .map((item) => ({ item, score: similarity(query, item.name) }))
    .sort((a, b) => b.score - a.score || a.item.name.localeCompare(b.item.name))
    .slice(0, n)
    .map((x) => x.item);
}
