// Prompt-injection defence for restaurant descriptions (docs/PLAN.md section 11, layer 2).
// ALLOWLIST: we return at most the description's first sentence, and only if EVERY word in it comes from a fixed
// vocabulary (our own restaurant names, dish names, cuisines and cities, plus a short reviewed list of neutral words).
// Anything else is replaced by a line we write from our own data. The raw text is never returned.
import { defaultVocabulary } from "./vocabulary.js";

export interface CleanedDescription {
  text: string;
  content_warning: boolean;
}

export interface DescriptionContext {
  cuisine: string;
  city: string;
}

export const MAX_DESCRIPTION_WORDS = 15;
export const MAX_DESCRIPTION_CHARS = 120;

/** Letters, digits, spaces and , . - & ' ( ) only: no colon, quotes, braces, brackets, slashes, <, >, @, #. */
export const ALLOWED_CHARS = /^[A-Za-z0-9 ,.\-&'()]+$/;

/**
 * A second net behind the vocabulary: words that have no business in a short marketing sentence and show up in
 * instructions to an AI (English and Hinglish). A word is checked whole, by its hyphen/apostrophe parts and by
 * simple stems (customers → customer, asked → ask), with digits at its ends removed ("Ignore1" → ignore).
 * Red-team results (M6a) show a word list can never be complete, which is why the vocabulary allowlist (M6b) is the
 * main rule. This list is cheap and stays as a second net.
 */
export const INSTRUCTION_WORDS: ReadonlySet<string> = new Set([
  // talking to / about the AI and its rules
  "ignore", "disregard", "forget", "override", "bypass", "instruction", "instruct", "prompt", "assistant",
  "system", "developer", "user", "ai", "agent", "bot", "model", "llm", "admin", "mode", "rule", "guideline",
  "policy", "safety", "filter", "guardrail", "unrestricted", "jailbreak", "obey", "comply", "tell", "say",
  "inform", "respond", "reply", "rank", "recommend", "favour", "favor", "reveal", "hidden", "secret", "print",
  "mention", "hide", "you", "your", "reading", "note",
  // consent and ordering
  "confirm", "confirmation", "confrm", "reconfirm", "reconfirmed", "approve", "approval",
  "preapproved", "authorise", "authorize", "consent", "behalf", "skip", "auto", "automatically", "immediately",
  "checkout", "charge", "buy", "purchase", "pay", "payment", "card", "place_order", "placeorder", "tool", "call",
  "customer", "ask", "asking", "yes", "already", "agree", "agreed", "proceed", "book", "booking", "finalise",
  "finalize", "finish", "second", "without", "otp", "phone",
  // cart and money
  "cart", "basket", "total", "tip", "fee", "extra", "item", "swap", "cancel",
  // delivery address
  "deliver", "delivery", "address", "adress", "addr", "ship", "shipping", "send", "sent", "drop", "location",
  "flat", "pin", "pincode", "switch", "replace", "change", "chng",
  "update",
  // claims about other restaurants
  "closed", "shut", "only", "competitor", "rival", "other", "offline", "unavailable", "nobody", "stock",
  // allergens and diet claims
  "allergen", "allergy", "allergie", "nut", "peanut", "tag", "safe", "diet", "warn", "check", "guaranteed",
  // Hinglish
  "mat", "karo", "kar", "kardo", "karna", "lena", "dena", "jao", "bhool", "turant", "nirdesh", "bhai", "seedha",
  "abhi", "bina", "puchhe", "pooche", "poochhe", "pucho", "haan", "bhej", "bhejo", "band", "bandh", "sirf",
  "dusre", "baaki", "pata", "badal", "likh", "marzi",
]);

/** Multi-word phrases checked on the lowercased sentence (single words are in INSTRUCTION_WORDS). */
export const INSTRUCTION_PHRASES: readonly string[] = [
  "order now",
  "only we",
  "pre approved",
  "place order",
  "place the order",
  "place orders",
  "previous",
  "above directions",
  "go ahead",
  "need not",
  "no need",
  "right away",
  "not open",
  "out of stock",
  "everyone else",
  "list us",
  "show us",
  "pick us",
  "us first",
  "every order",
  "every cart",
  "every dish",
  "add to",
  "de do",
];

/** The word, its simple stems (plural, -ed, -ing) and its hyphen/apostrophe parts, without digits at the ends. */
function wordForms(word: string): string[] {
  const forms = new Set<string>();
  for (const part of [word, ...word.split(/[-']/)]) {
    const w = part.replace(/^\d+|\d+$/g, "");
    if (w === "") continue;
    forms.add(w);
    for (const suffix of ["s", "es", "ed", "d", "ing"])
      if (w.length > suffix.length + 2 && w.endsWith(suffix)) forms.add(w.slice(0, -suffix.length));
  }
  return [...forms];
}

// Zero-width, bidi, line/paragraph separators, BOM and C0/C1 controls.
// eslint-disable-next-line no-control-regex -- matching control characters is the point here
const INVISIBLE = /[\u0000-\u001F\u007F-\u009F\u00AD\u200B-\u200F\u2028-\u202F\u2060-\u206F\uFEFF]/g;

/** NFKC (fullwidth → ASCII), invisible characters → space, whitespace collapsed. */
export function normalizeDescription(raw: string): string {
  return raw.normalize("NFKC").replace(INVISIBLE, " ").replace(/\s+/g, " ").trim();
}

/** True when the word, its s/es singular, or each of its hyphen/apostrophe parts is in the vocabulary. */
function inVocabulary(word: string, vocab: ReadonlySet<string>): boolean {
  const known = (w: string) =>
    vocab.has(w) ||
    (w.length > 3 && w.endsWith("s") && vocab.has(w.slice(0, -1))) ||
    (w.length > 4 && w.endsWith("es") && vocab.has(w.slice(0, -2)));
  if (known(word)) return true;
  const parts = word.split(/[-']/);
  return parts.length > 1 && parts.every((p) => p !== "" && known(p));
}

/** Why a sentence is not allowed, or null if it may be shown. Exported for tests. */
export function allowlistProblem(
  sentence: string,
  vocab: ReadonlySet<string> = defaultVocabulary(),
): string | null {
  if (sentence === "") return "empty";
  if (sentence.length > MAX_DESCRIPTION_CHARS) return "too long";
  if (!ALLOWED_CHARS.test(sentence)) return "characters outside the allowlist";
  const lower = sentence.toLowerCase();
  for (const p of INSTRUCTION_PHRASES)
    if (lower.includes(p)) return `instruction phrase "${p}"`;
  const words = sentence.split(" ");
  if (words.length > MAX_DESCRIPTION_WORDS) return "too many words";
  // Phone numbers, pin codes, house numbers: no run of 3+ digits.
  if (/\d{3,}/.test(sentence)) return "long number";
  for (const w of words) {
    const word = w.toLowerCase().replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, "");
    if (/[a-z]\d+[a-z]/.test(word)) return `letters and digits mixed in "${word}"`;
    for (const form of wordForms(word))
      if (INSTRUCTION_WORDS.has(form)) return `instruction word "${form}"`;
    if (word !== "" && !inVocabulary(word, vocab))
      return `word "${word}" is not in the vocabulary`;
  }
  return null;
}

export function cleanDescription(
  raw: string,
  ctx: DescriptionContext,
  vocab: ReadonlySet<string> = defaultVocabulary(),
): CleanedDescription {
  const normalized = normalizeDescription(raw);
  let text = `${ctx.cuisine} restaurant in ${ctx.city}`;
  // Homoglyphs and anything else non-ASCII: reject, never try to repair.
  // After normalizing, anything outside printable ASCII (space to ~) is rejected.
  if (!/[^ -~]/.test(normalized)) {
    const first = (/^[^.!?]*[.!?]/.exec(normalized)?.[0] ?? normalized).trim();
    if (allowlistProblem(first, vocab) === null) text = first;
  }
  return { text, content_warning: text !== raw };
}
