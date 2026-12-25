"use client";
// Voice ordering (bonus): the browser's Web Speech API, in and out. No server calls and no extra cost.
// Voice is only text: the transcript goes through the same chat send as typing, so the confirmation gate and the
// ₹2000 double-yes (both in the API's guardrail code) apply to a spoken "yes" exactly as to a typed one.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

export type VoiceLang = "en-IN" | "hi-IN";
export const VOICE_LANGS: Record<VoiceLang, { short: string; name: string }> = {
  "en-IN": { short: "EN", name: "English" },
  "hi-IN": { short: "HI", name: "Hinglish" },
};

const LANG_KEY = "twiggy.voice.lang";
const SPEAK_KEY = "twiggy.voice.speak";

/** localStorage can be blocked (private mode, policy): reads fall back, writes are ignored. */
function readPref(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}
function writePref(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* not remembered; the toggle still works for this page */
  }
}

// ---- Speech in -------------------------------------------------------------------------------------------------

// The DOM typings do not ship SpeechRecognition in every browser setup; only what we use is declared.
interface RecognitionResult {
  0: { transcript: string };
  isFinal: boolean;
}
interface RecognitionEvent {
  results: ArrayLike<RecognitionResult>;
}
interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: RecognitionEvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type RecognitionCtor = new () => Recognition;

function recognitionCtor(): RecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/** What the person sees for each recognition error: friendly, and what to do next. */
export function voiceErrorMessage(error: string): string | null {
  switch (error) {
    case "not-allowed":
    case "service-not-allowed":
      return "Microphone access is blocked. Allow the microphone for this site in your browser settings, or just type your order.";
    case "no-speech":
      return "I didn't hear anything. Tap the mic and try again.";
    case "audio-capture":
      return "I can't find a microphone. Check that one is connected, or type your order.";
    case "network":
      return "Voice needs an internet connection. Check your connection, or type your order.";
    case "language-not-supported":
      return "This browser can't listen in that language. Switch the language or type your order.";
    case "aborted":
      return null; // we stopped it ourselves
    default:
      return "Voice input didn't work this time. Please try again, or type your order.";
  }
}

const noSubscribe = () => () => {};

interface VoiceInputOptions {
  lang: VoiceLang;
  /** The words heard so far (partial, then final), for the live text in the input box. */
  onTranscript: (text: string) => void;
  /** The finished sentence, after the person stopped (tap) or paused (silence). */
  onFinal: (text: string) => void;
  /** Something went wrong, in words for the person; null clears the message. */
  onProblem: (message: string | null) => void;
}

/** Push-to-talk: start() listens; stop() (a tap) or a pause ends it, and the sentence goes to onFinal. */
export function useVoiceInput(options: VoiceInputOptions) {
  const isSupported = useSyncExternalStore(
    noSubscribe,
    () => recognitionCtor() !== null,
    () => false,
  );
  const [isListening, setIsListening] = useState(false);
  const active = useRef<Recognition | null>(null);
  // The newest callbacks, so a recognition started earlier never calls a stale send.
  const latest = useRef(options);
  useEffect(() => {
    latest.current = options;
  });

  const start = useCallback(() => {
    const Ctor = recognitionCtor();
    if (!Ctor || active.current) return;
    latest.current.onProblem(null);
    let heard = "";
    let failed = false;
    try {
      const rec = new Ctor();
      rec.lang = latest.current.lang;
      rec.continuous = false; // the browser ends the turn by itself after a pause
      rec.interimResults = true;
      rec.maxAlternatives = 1;
      rec.onresult = (e) => {
        let text = "";
        for (let i = 0; i < e.results.length; i += 1) text += e.results[i]![0].transcript;
        heard = text.replace(/\s+/g, " ").trim();
        latest.current.onTranscript(heard);
      };
      rec.onerror = (e) => {
        failed = true;
        latest.current.onProblem(voiceErrorMessage(e.error));
      };
      rec.onend = () => {
        active.current = null;
        setIsListening(false);
        if (failed) latest.current.onTranscript("");
        else if (heard) latest.current.onFinal(heard);
        else latest.current.onTranscript("");
      };
      active.current = rec;
      rec.start();
      setIsListening(true);
    } catch {
      active.current = null;
      setIsListening(false);
      latest.current.onProblem(voiceErrorMessage("other"));
    }
  }, []);

  const stop = useCallback(() => active.current?.stop(), []);

  // Leaving the page must not leave the microphone open.
  useEffect(
    () => () => {
      const rec = active.current;
      if (!rec) return;
      rec.onresult = rec.onerror = rec.onend = null;
      rec.abort();
      active.current = null;
    },
    [],
  );

  return { isSupported, isListening, start, stop };
}

// ---- Speech out ------------------------------------------------------------------------------------------------

const synthesis = (): SpeechSynthesis | null =>
  typeof window !== "undefined" && "speechSynthesis" in window && "SpeechSynthesisUtterance" in window
    ? window.speechSynthesis
    : null;

/** The spoken replies: off by default, remembered in localStorage. Reads only the text it is given. */
export function useSpeechOutput(lang: VoiceLang) {
  const isSupported = useSyncExternalStore(
    noSubscribe,
    () => synthesis() !== null,
    () => false,
  );
  // The chat mounts after its history is read in the browser, so reading localStorage here cannot mismatch a server render.
  const [isOn, setIsOn] = useState(() => readPref(SPEAK_KEY) === "1");

  const cancel = useCallback(() => {
    try {
      synthesis()?.cancel();
    } catch {
      /* nothing is speaking */
    }
  }, []);

  const speak = useCallback(
    (text: string) => {
      const synth = synthesis();
      if (!synth || !text) return;
      try {
        synth.cancel();
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = lang;
        const voices = synth.getVoices();
        const voice = voices.find((v) => v.lang.replace("_", "-") === lang) ?? voices.find((v) => v.lang.startsWith(lang.slice(0, 2)));
        if (voice) utterance.voice = voice;
        synth.speak(utterance);
      } catch {
        /* a voice that fails to start is not worth an error */
      }
    },
    [lang],
  );

  const toggle = useCallback(() => {
    setIsOn((on) => {
      writePref(SPEAK_KEY, on ? "0" : "1");
      return !on;
    });
    cancel(); // turning it off stops the voice at once; turning it on starts with the next reply
  }, [cancel]);

  useEffect(() => cancel, [cancel]);

  return { isSupported, isOn, toggle, speak, cancel };
}

/** The language for listening and speaking, remembered between visits. */
export function useVoiceLang(): [VoiceLang, () => void] {
  const [lang, setLang] = useState<VoiceLang>(() => (readPref(LANG_KEY) === "hi-IN" ? "hi-IN" : "en-IN"));
  const toggle = useCallback(() => {
    setLang((l) => {
      const next: VoiceLang = l === "en-IN" ? "hi-IN" : "en-IN";
      writePref(LANG_KEY, next);
      return next;
    });
  }, []);
  return [lang, toggle];
}
