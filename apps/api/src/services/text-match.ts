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
  /** Words to match (filters, filler and spice words removed, plurals stripped, Hinglish food words translated). */
  terms: string[];
  minSpice?: number;
  maxSpice?: number;
  /** Read from the query text ("under 200", "veg", "within 30 minutes"); an explicit argument wins over these. */
  maxPrice?: number;
  maxEta?: number;
  vegOnly?: boolean;
  nonvegOnly?: boolean;
  /** The query said "veg": a dish named "Veg Thali" is an exact match for "veg thali". */
  hadVegWord: boolean;
  /** Human-readable list of what was read from the text, for a notice. */
  applied: string[];
}

/** Words that carry no food meaning in a spoken request (English and Hinglish). */
const FILLER = new Set([
  "a", "an", "the", "some", "any", "me", "my", "i", "we", "want", "need", "like", "give", "get", "show", "find",
  "order", "please", "pls", "something", "anything", "food", "foods", "dish", "dishes", "item", "items", "for", "with",
  "to", "of", "and", "or", "near", "nearby", "nice", "good", "best", "tasty", "yummy", "delicious", "option", "options",
  "under", "below", "upto", "within", "that", "which", "arrive", "arrives", "arriving", "deliver", "delivers",
  "delivered", "delivery", "in", "on", "at", "by", "is", "are", "be", "it", "this", "can", "could", "would", "will",
  "just", "today", "now", "fast", "quick", "quickly", "kuch", "koi", "chahiye", "dikhao", "batao", "mujhe", "ek", "mangwa", "mangwao", "mangwado", "do", "ke", "ka", "ki",
]);

/** Hinglish and variant food words, translated to the word our data uses. Kept short: only words that are safe. */
const FOOD_WORDS: Record<string, string> = {
  mithai: "dessert", meetha: "dessert", sweet: "dessert", chawal: "rice", murgh: "chicken", murga: "chicken",
  anda: "egg", ande: "egg", machli: "fish", machhi: "fish", jhinga: "prawn",
};

const MINUTE_WORDS = new Set(["min", "mins", "minute", "minutes"]);
const MONEY_WORDS = new Set(["rs", "rupee", "rupees", "rupaye", "inr"]);
const PRICE_TRIGGERS = new Set(["under", "below", "upto", "within", "that", "which", "arrive", "arrives", "arriving", "deliver", "delivers",
  "delivered", "delivery", "in", "on", "at", "by", "is", "are", "be", "it", "this", "can", "could", "would", "will",
  "just", "today", "now", "fast", "quick", "quickly", "max", "maximum", "than", "budget"]);
const ETA_TRIGGERS = new Set(["in", "within", "under", "below", "upto", "than"]);

/**
 * The query's words, minus what is really a filter. "veg dosa under 200" → terms ["dosa"], veg_only, max_price 200.
 * Spice words (PLAN section 7), prices ("under 200", "200 ke andar"), arrival times ("within 30 minutes", "in 30 min")
 * and "veg" / "non veg" become filters; filler words are dropped. A number that follows none of these stays a term,
 * so "Spice House 7" still finds the restaurant.
 */
export function parseQuery(query: string | undefined): ParsedQuery {
  const raw = words(query ?? "");
  // "up to" is one word.
  const w: string[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    if (raw[i] === "up" && raw[i + 1] === "to") {
      w.push("upto");
      i += 1;
    } else w.push(raw[i]!);
  }
  const out: ParsedQuery = { terms: [], hadVegWord: false, applied: [] };
  const used = new Array<boolean>(w.length).fill(false);
  const take = (...idx: number[]) => idx.forEach((k) => k >= 0 && k < w.length && (used[k] = true));
  const isNum = (k: number) => /^\d{1,6}$/.test(w[k] ?? "") && Number(w[k]) > 0;

  // Numbers: minutes, then rupees.
  for (let i = 0; i < w.length; i += 1) {
    if (!isNum(i) || used[i]) continue;
    const n = Number(w[i]);
    if (MINUTE_WORDS.has(w[i + 1] ?? "")) {
      out.maxEta = n;
      out.applied.push(`max_eta_minutes ${n}`);
      take(i, i + 1);
      if (ETA_TRIGGERS.has(w[i - 1] ?? "")) take(i - 1);
      if (w[i - 1] === "than" && (w[i - 2] === "less" || w[i - 2] === "cheaper")) take(i - 2);
      continue;
    }
    let before = i - 1;
    if (MONEY_WORDS.has(w[before] ?? "")) before -= 1;
    const after = MONEY_WORDS.has(w[i + 1] ?? "") ? i + 1 : i;
    if (PRICE_TRIGGERS.has(w[before] ?? "")) {
      out.maxPrice = n;
      out.applied.push(`max_price ${n}`);
      take(i, before, i - 1, after);
      if (w[before] === "than" && (w[before - 1] === "less" || w[before - 1] === "cheaper")) take(before - 1);
    } else if ((w[after + 1] === "ke" && w[after + 2] === "andar") || w[after + 1] === "tak") {
      out.maxPrice = n;
      out.applied.push(`max_price ${n}`);
      take(i, after, after + 1, after + 2);
    }
  }

  for (let i = 0; i < w.length; i += 1) {
    if (used[i]) continue;
    const word = w[i]!;
    const next = w[i + 1];
    if ((word === "not" || word === "non" || word === "less") && (next === "spicy" || next === "spice")) {
      // "not spicy" → mild. "less spicy" is relative to another dish: the caller passes max_spice.
      if (word !== "less") out.maxSpice = 1;
      i += 1;
    } else if (word === "spicy" || word === "teekha" || word === "tikha") out.minSpice = 3;
    else if (word === "mild") out.maxSpice = 1;
    else if (word === "nonveg" || (word === "non" && next === "veg")) {
      out.nonvegOnly = true;
      out.applied.push("non-veg only");
      if (word === "non") i += 1;
    } else if (word === "veg" || word === "vegetarian" || word === "veggie") {
      out.vegOnly = true;
      out.hadVegWord = true;
      if (!out.applied.includes("veg_only")) out.applied.push("veg_only");
    } else if (FILLER.has(word)) continue;
    else {
      const one = singular(word);
      out.terms.push(FOOD_WORDS[one] ?? FOOD_WORDS[word] ?? one);
    }
  }
  return out;
}

/** The words of a dish name without its size or variant in brackets ("Masala Dosa (Large)" → masala, dosa). */
export function baseNameWords(name: string): string[] {
  return words(name.replace(/\([^)]*\)/g, " "));
}

/**
 * How well a dish matches the query terms: 3 = the dish's name is exactly the query ("masala dosa" → Masala Dosa),
 * 2 = every term starts a word of the dish name, 1 = every term starts a word of the dish name or of its
 * restaurant's cuisine ("chinese noodles", "dessert"), 0 = no match.
 */
export function dishMatchLevel(
  terms: string[],
  dishName: string,
  cuisine: string,
  hadVegWord: boolean,
): 0 | 1 | 2 | 3 {
  if (terms.length === 0) return 0;
  const nameWords = words(dishName);
  if (matchesAll(terms, nameWords)) {
    const base = new Set(baseNameWords(dishName).map(singular));
    const want = new Set([...terms, ...(hadVegWord ? ["veg"] : [])]);
    const exact = base.size === want.size && [...want].every((t) => base.has(t));
    return exact ? 3 : 2;
  }
  return matchesAll(terms, [...nameWords, ...words(cuisine)]) ? 1 : 0;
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
