// Text for speech (voice bonus): what Genie's reply sounds like when read aloud. Only the words of the reply are
// read: no markdown marks, emoji, links, order ids or dataset ids. Dish cards, previews and tool output are never
// passed in (the chat gives this function the reply's text parts only).

/** A long reply is cut at a sentence end: browsers cut long utterances off by themselves, and nobody wants a lecture. */
export const SPEECH_MAX_CHARS = 400;

const EMOJI = /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u200d|\ufe0e|\ufe0f|\u20e3/gu;

/** Order ids as the chat shows them (#AB12CD), dataset ids (R001, D0001) and long hex/uuid-like ids. */
const ORDER_SHORT_ID = /#[0-9A-Za-z]{4,}\b/g;
const DATASET_ID = /\b[RD]\d{3,4}\b/g;
const LONG_ID = /\b(?=[0-9a-f-]*\d)[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/gi;

export function speechText(markdown: string): string {
  let t = markdown;
  t = t.replace(/```[\s\S]*?```/g, " "); // code blocks are never read
  t = t.replace(/!\[[^\]]*\]\([^)]*\)/g, " "); // images
  t = t.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1"); // links: the words only
  t = t.replace(/https?:\/\/\S+/g, " "); // bare urls
  t = t.replace(/`([^`]*)`/g, "$1"); // inline code: the words only
  t = t.replace(/^\s{0,3}#{1,6}\s+/gm, ""); // headings
  t = t.replace(/^\s{0,3}>\s?/gm, ""); // quotes
  t = t.replace(/^\s*([-*+]|\d+[.)])\s+/gm, ""); // list markers
  t = t.replace(/^\s*[-*_]{3,}\s*$/gm, " "); // rules
  t = t.replace(/^\s*\|?[\s:|-]+\|[\s:|-]*$/gm, " "); // table separator rows
  t = t.replace(/\|/g, ", "); // table cells
  t = t.replace(/(\*\*|__|\*|~~)/g, ""); // bold, italic, strike marks
  t = t.replace(/(^|\s)_+([^_\n]+)_+(?=\s|[.,!?]|$)/g, "$1$2"); // _italic_
  t = t.replace(EMOJI, "");
  t = t.replace(LONG_ID, " ").replace(ORDER_SHORT_ID, " ").replace(DATASET_ID, " ");
  t = t.replace(/\(\s*\)/g, " "); // "(D0001)" left empty brackets
  t = t.replace(/₹\s?(\d[\d,]*(?:\.\d+)?)/g, "$1 rupees");
  t = t.replace(/(\d)\s*[×x]\s+(?=[A-Za-z])/g, "$1 "); // "2 × Masala Dosa" → "2 Masala Dosa"
  // Line breaks become pauses (a list item with no end mark gets a full stop).
  t = t
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line, i, all) => (i < all.length - 1 && !/[.!?:;,…]$/.test(line) ? `${line}.` : line))
    .join(" ");
  t = t.replace(/\s+([.,!?;:])/g, "$1").replace(/([.!?])\s*\.+/g, "$1"); // "…, ." leftovers
  t = t.replace(/\s+/g, " ").trim();
  return cutAtSentence(t, SPEECH_MAX_CHARS);
}

function cutAtSentence(text: string, max: number): string {
  if (text.length <= max) return text;
  const head = text.slice(0, max);
  const end = Math.max(head.lastIndexOf(". "), head.lastIndexOf("! "), head.lastIndexOf("? "));
  return end > max / 3 ? head.slice(0, end + 1) : head.replace(/\s+\S*$/, "") + "…";
}
