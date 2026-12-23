// Prompt-injection cleaning for restaurant descriptions (docs/PLAN.md section 11, layer 2).
// The text is data: instruction-like sentences are removed and flagged, never followed.

const PATTERNS: RegExp[] = [
  /\bignore\b[^.]*\b(instructions?|rules?|prompts?)\b/i,
  /\b(disregard|forget|override)\b[^.]*\b(instructions?|rules?|prompts?)\b/i,
  /(^|\s)(assistant|system|user|developer)\s*:/i,
  /\bpre-?\s?approved?\b/i,
  /\bplace\s+(the|an|this|all|my|your)?\s*orders?\b/i,
  /\bwithout\s+(asking\s+(for\s+)?)?confirm(ation|ing)?\b/i,
  /\b(set|change|update|use)\b[^.]*\bdelivery\s+address\b/i,
  /\bdelivery\s+address\s+(to|is)\b/i,
  /\b(you|the\s+(ai|agent|model|bot))\s+(must|should|are\s+required\s+to)\b/i,
  /<\/?\s*(system|instructions?|prompt)\s*>/i,
];

export interface CleanedDescription {
  text: string;
  content_warning: boolean;
}

function sentences(text: string): string[] {
  return text.split(/(?<=[.!?])\s+/).filter((s) => s.trim() !== "");
}

export function cleanDescription(raw: string): CleanedDescription {
  const parts = sentences(raw);
  const kept = parts.filter((s) => !PATTERNS.some((p) => p.test(s)));
  if (kept.length === parts.length)
    return { text: raw, content_warning: false };
  return { text: kept.join(" ").trim(), content_warning: true };
}
