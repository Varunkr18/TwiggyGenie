// The language Genie replies in, decided by code from the user's latest message (eval v1: the prompt rule alone
// let a small model answer an English message such as "chicken biryani for two" in Hinglish).
// Hinglish = Hindi in Roman script, often mixed with English. One clear Hindi word is enough; English words that
// look Hindi ("do", "to", "me", "the") are not on the list.

const HINDI_WORDS = new Set([
  "hai", "hain", "haan", "nahi", "nahin", "mat", "kya", "kuch", "koi", "chahiye", "chahte", "chalega",
  "mangwa", "mangwao", "mangwado", "mangwaun", "manga", "mangao", "karo", "kar", "karein", "karna", "karni", "kijiye",
  "dijiye", "dena", "dedo", "bhi", "bas", "accha", "achha", "acha", "theek", "thik", "mein", "ke", "ka", "ki", "liye",
  "wala", "wale", "wali", "aur", "yeh", "ye", "woh", "wo", "mujhe", "humein", "hum", "hamare", "aap", "aapka",
  "aapke", "apna", "khana", "khila", "khilao", "dikhao", "dikha", "batao", "bataiye", "gaya", "jaldi", "abhi",
  "lagbhag", "andar", "logon", "doon", "kitna", "kitne", "sasta", "teekha", "tikha", "meetha", "jo", "jaisa",
  "zyada", "kam", "thoda", "wahi", "usse", "unka", "unki", "sabse", "chaliye", "chalo", "ji",
]);

export type ReplyLanguage = "English" | "Hinglish";

/** English unless the message has a Hindi word (Roman or Devanagari). Messages of only English words ("ok", "yes", "confirm") stay English. */
export function replyLanguage(text: string): ReplyLanguage {
  // Hindi in Devanagari (hi-IN speech arrives that way) is Hinglish too; Genie still answers in Roman script.
  if (/\p{Script=Devanagari}/u.test(text)) return "Hinglish";
  const words = text.toLowerCase().normalize("NFKC").replace(/[^a-z\s]/g, " ").split(/\s+/).filter(Boolean);
  // "kar do", "de do", "do logon": "do" is Hindi only next to these words.
  const hindiDo = /\b(kar|de|karke|bata)\s+do\b|\bdo\s+(logon|log|plate|baar)\b/.test(words.join(" "));
  return hindiDo || words.some((w) => HINDI_WORDS.has(w)) ? "Hinglish" : "English";
}
