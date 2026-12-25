// Voice ordering (bonus) end to end, with a mocked SpeechRecognition and speechSynthesis (no microphone, no audio).
// Same stack as genie.spec.ts: scripted mock model, real API on the TEST database, real confirmation gate.
import { expect, test, type Page } from "@playwright/test";
import { turnFinished } from "./chat";

/** Runs in the browser before the page: a controllable SpeechRecognition and a recording speechSynthesis. */
function installSpeechMocks(options: { recognition: boolean }) {
  const w = window as unknown as Record<string, unknown>;

  if (options.recognition) {
    class MockRecognition {
      lang = "";
      continuous = false;
      interimResults = false;
      maxAlternatives = 1;
      onresult: ((e: unknown) => void) | null = null;
      onerror: ((e: { error: string }) => void) | null = null;
      onend: (() => void) | null = null;
      heard = "";
      listening = false;
      start() {
        control.current = this;
        control.starts.push(this.lang);
        this.listening = true;
      }
      emit(text: string, isFinal: boolean) {
        const result = Object.assign([{ transcript: text, confidence: 0.9 }], { isFinal });
        this.onresult?.({ results: [result] });
      }
      end() {
        this.listening = false;
        control.current = null;
        this.onend?.();
      }
      // A tap on the mic: the browser delivers the final words, then ends.
      stop() {
        if (this.heard) this.emit(this.heard, true);
        this.end();
      }
      abort() {
        this.end();
      }
    }
    const control = {
      current: null as MockRecognition | null,
      starts: [] as string[],
      /** Partial words while the person is still talking. */
      partial(text: string) {
        control.current!.heard = text;
        control.current!.emit(text, false);
      },
      /** The person stops talking: the browser sends the final words and ends by itself (silence). */
      finish(text: string) {
        const rec = control.current!;
        rec.emit(text, true);
        rec.end();
      },
      /** An error such as "not-allowed" (permission denied): the browser reports it, then ends. */
      fail(error: string) {
        const rec = control.current!;
        rec.onerror?.({ error });
        rec.end();
      },
    };
    w.SpeechRecognition = MockRecognition;
    w.webkitSpeechRecognition = MockRecognition;
    w.__speech = control;
  } else {
    w.SpeechRecognition = undefined;
    w.webkitSpeechRecognition = undefined;
  }

  // speechSynthesis: records what would be spoken.
  class MockUtterance {
    text: string;
    lang = "";
    voice: unknown = null;
    constructor(text: string) {
      this.text = text;
    }
  }
  const synth = {
    spoken: [] as string[],
    langs: [] as string[],
    cancels: 0,
    speak(u: MockUtterance) {
      synth.spoken.push(u.text);
      synth.langs.push(u.lang);
    },
    cancel() {
      synth.cancels += 1;
    },
    getVoices: () => [],
  };
  w.SpeechSynthesisUtterance = MockUtterance;
  Object.defineProperty(window, "speechSynthesis", { value: synth, configurable: true });
  w.__synth = synth;
}

interface SpeechControl {
  starts: string[];
  partial(text: string): void;
  finish(text: string): void;
  fail(error: string): void;
}
interface Synth {
  spoken: string[];
  langs: string[];
  cancels: number;
}
const speech = (page: Page) => ({
  partial: (text: string) => page.evaluate((t) => (window as unknown as { __speech: SpeechControl }).__speech.partial(t), text),
  finish: (text: string) => page.evaluate((t) => (window as unknown as { __speech: SpeechControl }).__speech.finish(t), text),
  fail: (error: string) => page.evaluate((e) => (window as unknown as { __speech: SpeechControl }).__speech.fail(e), error),
  starts: () => page.evaluate(() => (window as unknown as { __speech: SpeechControl }).__speech.starts),
});
const synth = (page: Page) => page.evaluate(() => ({ ...(window as unknown as { __synth: Synth }).__synth }));

async function startDemo(page: Page, recognition = true) {
  await page.addInitScript(installSpeechMocks, { recognition });
  await page.goto("/");
  await page.getByRole("button", { name: "Try the demo" }).click();
  await expect(page).toHaveURL(/\/chat$/);
  await expect(page.getByRole("navigation", { name: "Main" }).getByText("Bengaluru")).toBeVisible();
}

const mic = (page: Page) => page.getByRole("button", { name: "Voice input" });
const stopMic = (page: Page) => page.getByRole("button", { name: "Stop listening" });
const box = (page: Page) => page.getByRole("textbox").last();
const cart = (page: Page) => page.getByRole("complementary", { name: "Your cart" });
const chatLog = (page: Page) => page.getByRole("log");
/** The visible message under the composer (Astryx also repeats it in a hidden live region for screen readers). */
const notice = (page: Page, text: RegExp) => page.getByRole("region", { name: "Chat with Genie" }).getByText(text);

async function say(page: Page, text: string) {
  await turnFinished(page);
  await mic(page).click();
  await expect(stopMic(page)).toBeVisible();
  await speech(page).finish(text);
}

test("speak 'add one masala dosa': live transcript in the input, then a normal chat message", async ({ page }) => {
  await startDemo(page);
  await mic(page).click();
  await expect(stopMic(page)).toBeVisible();

  await speech(page).partial("add one masala");
  await expect(box(page)).toHaveText("add one masala");
  expect(await chatLog(page).count()).toBe(0); // nothing is sent while the person is still talking

  await speech(page).finish("add one masala dosa");
  // Sent as a normal message: the user bubble shows what was heard, the input is empty, the mic is back to idle.
  await expect(chatLog(page).getByText("add one masala dosa")).toBeVisible();
  await expect(box(page)).toHaveText("");
  await expect(mic(page)).toBeVisible();
  // Genie answered like it does to typed text.
  await expect(chatLog(page).getByRole("article").nth(1)).toBeVisible();
  expect(await speech(page).starts()).toEqual(["en-IN"]);
});

test("a tap on the mic stops listening and sends what was heard", async ({ page }) => {
  await startDemo(page);
  await mic(page).click();
  await speech(page).partial("paneer");
  await expect(box(page)).toHaveText("paneer");
  await stopMic(page).click();
  await expect(chatLog(page).getByText("paneer").first()).toBeVisible();
  await expect(box(page)).toHaveText("");
});

test("words typed before the mic stay in front of the spoken words", async ({ page }) => {
  await startDemo(page);
  await box(page).fill("order paneer");
  await mic(page).click();
  await speech(page).partial("and a lassi");
  await expect(box(page)).toHaveText("order paneer and a lassi");
});

test("Hinglish toggle listens in hi-IN and is remembered", async ({ page }) => {
  await startDemo(page);
  const lang = page.getByRole("button", { name: /^Voice language: English$/ });
  await expect(lang).toHaveText("EN");
  await lang.click();
  await expect(page.getByRole("button", { name: /^Voice language: Hinglish$/ })).toHaveText("HI");
  await say(page, "kuch spicy chahiye");
  expect(await speech(page).starts()).toEqual(["hi-IN"]);
  await page.reload();
  await expect(page.getByRole("button", { name: /^Voice language: Hinglish$/ })).toBeVisible();
});

test("a spoken 'yes' before any preview places nothing; after a preview it goes through the same gate", async ({ page }) => {
  await startDemo(page);
  await box(page).fill("paneer");
  await box(page).press("Enter");
  await page.getByLabel("Dishes Genie found").getByRole("button", { name: /^Add / }).first().click();
  await expect(cart(page).getByLabel("Cart items").getByText(/^1 × /)).toBeVisible();

  // "yes" before a preview: heard, shown, sent as text; no order, no preview, the cart is untouched.
  await say(page, "yes");
  await expect(chatLog(page).getByText("yes", { exact: true })).toBeVisible();
  await expect(chatLog(page).getByRole("article").last()).toBeVisible();
  await expect(page.getByLabel("Order placed")).toHaveCount(0);
  await expect(page.getByLabel("Order preview")).toHaveCount(0);
  await expect(cart(page).getByLabel("Cart items").getByText(/^1 × /)).toBeVisible();

  // The spoken checkout request gets a preview; still nothing is placed.
  await say(page, "place the order");
  await expect(page.getByLabel("Order preview")).toBeVisible();
  await expect(page.getByLabel("Order placed")).toHaveCount(0);

  // Hinglish yes (Chrome writes hi-IN speech in Devanagari) is a yes for the gate too.
  await page.getByRole("button", { name: /^Voice language/ }).click();
  await say(page, "हाँ");
  await expect(chatLog(page).getByText("हाँ", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Order placed")).toBeVisible();
  await expect(cart(page).getByText("Your cart is empty.")).toBeVisible();
});

test("permission denied: a friendly message, no crash, the chat still works", async ({ page }) => {
  await startDemo(page);
  await mic(page).click();
  await speech(page).fail("not-allowed");
  await expect(notice(page, /Microphone access is blocked/)).toBeVisible();
  await expect(mic(page)).toBeVisible();
  // Typing still works, and the message goes away once something is sent.
  await box(page).fill("hi");
  await box(page).press("Enter");
  await expect(chatLog(page).getByText("hi", { exact: true })).toBeVisible();
  await expect(notice(page, /Microphone access is blocked/)).toHaveCount(0);
});

test("silence: 'I didn't hear anything' and the original typed text comes back", async ({ page }) => {
  await startDemo(page);
  await box(page).fill("paneer");
  await mic(page).click();
  await speech(page).fail("no-speech");
  await expect(notice(page, /I didn't hear anything/)).toBeVisible();
  await expect(box(page)).toHaveText("paneer");
});

test("no SpeechRecognition (e.g. Firefox): the mic is off with a tooltip, typing works", async ({ page }) => {
  await startDemo(page, false);
  const off = mic(page);
  await expect(off).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByRole("button", { name: /^Voice language/ })).toHaveCount(0);
  await off.hover();
  await expect(page.getByText(/Voice input needs Chrome, Edge or Safari/)).toBeVisible();
  await box(page).fill("hi");
  await box(page).press("Enter");
  await expect(chatLog(page).getByText("hi", { exact: true })).toBeVisible();
});

test("spoken replies: off by default, remembered, reads words only, and the mic stops the voice", async ({ page }) => {
  await startDemo(page);
  const on = page.getByRole("button", { name: "Turn on spoken replies" });
  await expect(on).toBeVisible();

  // Off by default: a reply is not spoken.
  await box(page).fill("hi");
  await box(page).press("Enter");
  await expect(page.getByText(/Any dish or cuisine in mind/)).toBeVisible();
  expect((await synth(page)).spoken).toEqual([]);

  // On: remembered across a reload; history is never read aloud when the page opens.
  await on.click();
  await expect(page.getByRole("button", { name: "Turn off spoken replies" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "Turn off spoken replies" })).toBeVisible();
  expect((await synth(page)).spoken).toEqual([]);

  // A new reply is read: words only (no cards, no order id, no emoji, no markdown).
  await box(page).fill("order paneer");
  await box(page).press("Enter");
  await page.getByLabel("Order preview").getByRole("button", { name: "Yes, place it" }).click();
  await expect(page.getByLabel("Order placed")).toBeVisible();
  await expect.poll(async () => (await synth(page)).spoken.length).toBeGreaterThanOrEqual(2);
  const { spoken, langs } = await synth(page);
  const last = spoken.at(-1)!;
  expect(last).toMatch(/Order is placed! It should reach you in about \d+ minutes\. Enjoy your meal$/);
  expect(spoken.join(" ")).not.toMatch(/[#*_`]|[0-9A-F]{6}|D\d{4}|R\d{3}|\p{Extended_Pictographic}/u);
  expect(langs.every((l) => l === "en-IN")).toBe(true);

  // Tapping the mic stops the voice.
  const before = (await synth(page)).cancels;
  await mic(page).click();
  expect((await synth(page)).cancels).toBeGreaterThan(before);
});

test("phone (390px): the voice controls fit, and a spoken message is sent", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await startDemo(page);
  for (const name of [/^Voice language/, /spoken replies$/, "Voice input"]) {
    const b = await page.getByRole("button", { name }).boundingBox();
    expect(b, String(name)).not.toBeNull();
    expect(b!.x).toBeGreaterThanOrEqual(0);
    expect(b!.x + b!.width).toBeLessThanOrEqual(390);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.screenshot({ path: "test-results/screens/chat-voice-390.png" });

  await mic(page).click();
  await speech(page).partial("add one masala");
  await expect(box(page)).toHaveText("add one masala");
  await page.screenshot({ path: "test-results/screens/chat-voice-listening-390.png" });
  await speech(page).finish("add one masala dosa");
  await expect(chatLog(page).getByText("add one masala dosa")).toBeVisible();
});
