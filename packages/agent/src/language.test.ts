import { describe, expect, it } from "vitest";
import { replyLanguage } from "./language.ts";

describe("replyLanguage", () => {
  it.each(["chicken biryani for two", "yes", "ok", "confirm", "do it", "Dosa House 41, whatever they recommend", ""])(
    "%j is English",
    (text) => expect(replyLanguage(text)).toBe("English"),
  );

  it.each(["kuch spicy chahiye 300 ke andar", "haan", "order kar do", "do logon ke liye biryani", "bas itna hi"])(
    "%j is Hinglish",
    (text) => expect(replyLanguage(text)).toBe("Hinglish"),
  );
});
