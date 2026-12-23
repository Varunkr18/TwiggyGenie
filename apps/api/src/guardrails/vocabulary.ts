// The description vocabulary (docs/PLAN.md section 11, layer 2), built once at startup from our own dataset.
// The JSON is imported (bundled by esbuild), so no data file is read at runtime.
import dishes from "../../../../data/dishes.json" with { type: "json" };
import restaurants from "../../../../data/restaurants.json" with { type: "json" };

/**
 * Reviewed words a plain description may use besides our own names. Keep this list short and neutral:
 * no verbs that direct anyone (add, pick, send…), no claims about other restaurants, consent, prices or allergens.
 */
export const NEUTRAL_WORDS: readonly string[] = [
  "favourites", "cooked", "fresh", "authentic", "homestyle", "best", "classic", "served", "daily", "family",
  "traditional", "popular", "local", "made", "in", "and", "the", "of", "with", "for", "a", "an",
];

/** Lowercased alphabetic words of the given texts (numbers dropped) plus NEUTRAL_WORDS. */
export function buildVocabulary(texts: Iterable<string>): ReadonlySet<string> {
  const vocab = new Set<string>(NEUTRAL_WORDS);
  for (const text of texts)
    for (const w of text.toLowerCase().match(/[a-z]+/g) ?? []) vocab.add(w);
  return vocab;
}

/** The texts the vocabulary is built from: every restaurant name, cuisine and city, and every dish name. */
export const DATASET_TEXTS: readonly string[] = [
  ...restaurants.flatMap((r) => [r.name, r.cuisine, r.city]),
  ...dishes.map((d) => d.name),
];

let cached: ReadonlySet<string> | undefined;

/** The vocabulary of our dataset, built on first use. */
export function defaultVocabulary(): ReadonlySet<string> {
  cached ??= buildVocabulary(DATASET_TEXTS);
  return cached;
}
