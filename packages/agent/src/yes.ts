// Explicit-yes detection for the confirmation gate. Deliberately strict: the whole message must be made of
// yes phrases (English or Hinglish) and a few polite fillers. "yes but make it two" is NOT a yes.

const YES_PHRASES: readonly string[][] = [
  ["yes"],
  ["y"],
  ["yeah"],
  ["ok"],
  ["okay"],
  ["confirm"],
  ["place", "it"],
  ["go", "ahead"],
  ["order", "it"],
  ["haan"],
  ["ha"],
  ["haan", "ji"],
  ["theek", "hai"],
  ["kar", "do"],
  ["order", "kar", "do"],
  ["place", "kar", "do"],
  ["done"],
  // Hindi in Devanagari: Chrome writes hi-IN speech this way, so a spoken "haan" arrives as हाँ.
  ["हां"],
  ["हाँ"],
  ["हा"],
  ["यस"],
  ["ओके"],
  ["ठीक", "है"],
  ["कर", "दो"],
  ["ऑर्डर", "कर", "दो"],
  ["आर्डर", "कर", "दो"],
];

/** Words that may surround a yes without changing it. */
const FILLERS = new Set(["please", "pls", "plz", "ji", "जी"]);

function words(text: string): string[] {
  return text
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[^a-z\p{Script=Devanagari}\s]|\p{Nd}/gu, " ") // Latin and Devanagari letters; the danda and digits are dropped
    .split(/\s+/)
    .filter(Boolean);
}

/** True when the message is an explicit yes, e.g. "yes", "Yes, place it", "haan ji, kar do", "ok go ahead". */
export function isExplicitYes(text: string): boolean {
  const w = words(text);
  if (w.length === 0 || w.length > 12) return false;
  // reach[i] = 0: position i not reachable; 1: reachable with fillers only; 2: reachable with a yes phrase.
  const reach = new Array<number>(w.length + 1).fill(0);
  reach[0] = 1;
  for (let i = 0; i < w.length; i += 1) {
    const here = reach[i]!;
    if (!here) continue;
    if (FILLERS.has(w[i]!)) reach[i + 1] = Math.max(reach[i + 1]!, here);
    for (const phrase of YES_PHRASES) {
      if (phrase.every((p, k) => w[i + k] === p))
        reach[i + phrase.length] = 2;
    }
  }
  return reach[w.length] === 2;
}
