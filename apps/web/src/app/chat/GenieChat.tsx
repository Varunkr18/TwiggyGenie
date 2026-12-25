"use client";

import { Banner } from "@astryxdesign/core/Banner";
import {
  ChatComposer,
  ChatLayout,
  ChatMessage,
  ChatMessageBubble,
  ChatMessageList,
} from "@astryxdesign/core/Chat";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Markdown } from "@astryxdesign/core/Markdown";
import { Heading, Text } from "@astryxdesign/core/Text";
import { Token } from "@astryxdesign/core/Token";
import { useChat } from "@ai-sdk/react";
import { type Diet, mealSlot, orderByMention, speechText } from "@twiggy/shared";
import { DefaultChatTransport } from "ai";
import { type ReactNode, useEffect, useEffectEvent, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { CartRail } from "@/components/cart/CartRail";
import { LogoMark, Mascot } from "@/components/Mascot";
import { useCart } from "@/lib/cart-store";
import {
  CART_CHANGING_TOOLS,
  type ChatNotice,
  type GenieUIMessage,
  QUICK_REPLIES,
  TIME_CHIPS,
  type ToolEnd,
} from "@/lib/chat-types";
import { loadHistory, saveHistory } from "@/lib/chat-history";
import { endExpiredSession } from "@/lib/navigation";
import { useSpeechOutput, useVoiceInput, useVoiceLang } from "@/lib/voice";
import { DishCards } from "./DishCards";
import { OrderPlacedCard } from "./OrderPlacedCard";
import { PreviewCard } from "./PreviewCard";
import { ToolTrace } from "./ToolTrace";
import { VoiceControls } from "./VoiceControls";
import {
  type DishCardData,
  dishesOf,
  formatMs,
  type GeniePart,
  isToolPart,
  placedOf,
  previewOf,
  toolName,
  type ToolPart,
} from "./tool-parts";

/** One measured turn: from pressing send to the first visible word, tool card or question. */
export interface BrowserTiming {
  firstVisibleMs: number;
  totalMs?: number;
}
declare global {
  interface Window {
    __genieTimings?: BrowserTiming[];
  }
}

/** The profile the chat uses for the budget warning and the safety checks. */
export interface ChatProfile {
  city: string;
  diet: Diet;
  allergens: string[];
  budget: number;
}

/** What "Preview order" sends: Genie previews; nothing is placed without a yes (the gate in code). */
export const PREVIEW_MESSAGE = "place the order";

const NOTICE_STATUS: Record<ChatNotice["kind"], "info" | "warning" | "error"> = {
  rate_limit: "warning",
  daily_cap: "info",
  resting: "info",
  error: "error",
};

/** What Genie says in a turn, as words only: its text and its clarifying question (never cards, previews or ids). */
const replyWords = (m: GenieUIMessage) =>
  m.parts
    .map((p) =>
      p.type === "text"
        ? p.text
        : isToolPart(p) && toolName(p) === "clarify"
          ? ((p.input as { question?: string } | undefined)?.question ?? "")
          : "",
    )
    .join("\n");

const hasVisiblePart = (m: GenieUIMessage) =>
  m.parts.some(
    (p) => (p.type === "text" && p.text.trim().length > 0) || isToolPart(p) || p.type === "data-notice",
  );

/** Timings and raw codes are for developers: shown only in dev with ?debug=1 (never on the server render). */
const noSubscribe = () => () => {};
function useDebugMode(): boolean {
  return useSyncExternalStore(
    noSubscribe,
    () => process.env.NODE_ENV !== "production" && new URLSearchParams(window.location.search).get("debug") === "1",
    () => false,
  );
}

/** "Your usual" (G2) from the API: only a suggestion; the chip sends a chat message. */
export interface ChatUsual {
  dish: string;
  restaurant: string;
}

/** What the usual chip sends (through Genie and the confirmation gate, like any message). */
export const usualMessage = (u: ChatUsual) => `Get me my usual: ${u.dish} from ${u.restaurant}`;

/** The time-of-day chips, from the browser clock in India time. Empty on the server render (no mismatch). */
function useTimeChips(): readonly string[] {
  const slot = useSyncExternalStore(
    noSubscribe,
    () => mealSlot(new Date()),
    () => null,
  );
  return slot ? TIME_CHIPS[slot] : [];
}

/** The chat with this tab's saved history. Mounts after the history is read (it lives only in the browser). */
export function GenieChatWithHistory(props: GenieChatProps & { storageKey: string }) {
  const initial = useSyncExternalStore(
    noSubscribe,
    () => loadHistory(props.storageKey),
    () => null,
  );
  if (!initial) return null;
  return <GenieChat {...props} initialMessages={initial} />;
}

interface GenieChatProps {
  profile: ChatProfile;
  name: string | null;
  usual: ChatUsual | null;
}

/** The browser clock, read when a message is sent (outside render). */
const clock = () => performance.now();

const genieAvatar = <LogoMark size={32} />;

const timeOf = (ms: number) =>
  new Date(ms).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

/** "Genie is thinking" with three softly pulsing dots (still dots when motion is reduced). */
function Thinking() {
  return (
    <HStack gap={2} vAlign="center" role="status" aria-label="Genie is thinking">
      <Text color="secondary">Genie is thinking</Text>
      <HStack gap={1} vAlign="center" className="genie-dots" aria-hidden>
        <HStack className="genie-dot" />
        <HStack className="genie-dot" />
        <HStack className="genie-dot" />
      </HStack>
    </HStack>
  );
}

/** The right rail: the order on its way, the cart with steppers and the safety checks. */
export function GenieChat({
  profile,
  name,
  usual,
  storageKey,
  initialMessages,
}: GenieChatProps & { storageKey?: string; initialMessages?: GenieUIMessage[] }) {
  const isDebug = useDebugMode();
  const { refresh: refreshCart } = useCart();
  const [input, setInput] = useState("");
  const [voiceProblem, setVoiceProblem] = useState<string | null>(null);
  // What was typed before the mic was tapped: the spoken words are added after it.
  const typedBeforeMic = useRef("");
  const [timings, setTimings] = useState<Record<string, BrowserTiming>>({});
  // Browser clock: when the current turn was sent, and whether its first visible part has been timed.
  const sentAt = useRef<number | null>(null);
  const turnStart = useRef<number | null>(null);

  const timeChips = useTimeChips();
  const { messages, sendMessage, status, stop, error } = useChat<GenieUIMessage>({
    id: storageKey,
    messages: initialMessages,
    transport: useMemo(() => new DefaultChatTransport<GenieUIMessage>({ api: "/api/chat" }), []),
    onData: (part) => {
      // The cart refreshes the moment a cart change ends, not at the end of the turn.
      if (part.type === "data-tool-end" && part.data.code === "OK" && CART_CHANGING_TOOLS.has(part.data.name))
        refreshCart();
    },
    // The whole turn, on the same clock as the first visible word.
    onFinish: ({ message }) => {
      if (turnStart.current === null) return;
      const totalMs = performance.now() - turnStart.current;
      turnStart.current = null;
      setTimings((t) => ({
        ...t,
        [message.id]: { firstVisibleMs: t[message.id]?.firstVisibleMs ?? totalMs, totalMs },
      }));
      const latest = window.__genieTimings?.at(-1);
      if (latest && latest.totalMs === undefined) latest.totalMs = totalMs;
    },
    onError: (err) => {
      if (/UNAUTHORIZED|session ended/i.test(err.message)) endExpiredSession();
    },
  });
  const isBusy = status === "submitted" || status === "streaming";
  const last = messages.at(-1);

  // Voice is only text. Words heard fill the input live and are then sent like any typed message, so the
  // confirmation gate (a yes only counts after a preview; the ₹2000 double-yes) treats them the same.
  const [voiceLang, toggleVoiceLang] = useVoiceLang();
  const speech = useSpeechOutput(voiceLang);
  const mic = useVoiceInput({
    lang: voiceLang,
    onTranscript: (text) => setInput([typedBeforeMic.current, text].filter(Boolean).join(" ")),
    onFinal: (text) => send([typedBeforeMic.current, text].filter(Boolean).join(" ")),
    onProblem: setVoiceProblem,
  });

  // Genie's new reply is read aloud once it is complete (never the history, never while streaming).
  const spokenFor = useRef<string | undefined>(last?.id);
  useEffect(() => {
    if (isBusy || last?.role !== "assistant" || spokenFor.current === last.id) return;
    spokenFor.current = last.id;
    if (speech.isOn) speech.speak(speechText(replyWords(last)));
  }, [isBusy, last, speech]);

  function toggleMic() {
    if (mic.isListening) return mic.stop();
    speech.cancel(); // the mic stops Genie's voice
    typedBeforeMic.current = input.trim();
    mic.start();
  }

  // Save the history when a turn settles (not on every streamed token), and when the page goes away mid-turn
  // (a reload keeps what was on screen).
  const latestMessages = useRef(messages);
  useEffect(() => {
    latestMessages.current = messages;
    if (storageKey && !isBusy) saveHistory(storageKey, messages);
  }, [storageKey, isBusy, messages]);
  useEffect(() => {
    if (!storageKey) return;
    const save = () => saveHistory(storageKey, latestMessages.current);
    window.addEventListener("pagehide", save);
    return () => window.removeEventListener("pagehide", save);
  }, [storageKey]);

  // Time to first visible word, measured in the browser (window.__genieTimings; shown only with ?debug=1).
  useEffect(() => {
    if (sentAt.current === null || !last || last.role !== "assistant" || !hasVisiblePart(last)) return;
    const firstVisibleMs = performance.now() - sentAt.current;
    sentAt.current = null;
    const timing = { firstVisibleMs };
    window.__genieTimings = [...(window.__genieTimings ?? []), timing];
    setTimings((t) => ({ ...t, [last.id]: timing }));
  }, [last]);

  function send(text: string) {
    const value = text.trim();
    if (!value || isBusy) return;
    sentAt.current = clock();
    turnStart.current = sentAt.current;
    speech.cancel();
    setVoiceProblem(null);
    setInput("");
    void sendMessage({ text: value, metadata: { at: Date.now() } });
  }

  // "Preview order with Genie" from the cart sheet on another page lands here as /chat?ask=preview.
  // Sent from a timer (not the effect body); the URL is cleaned only when it is sent, so a dev double-mount sends once.
  const askOnce = useEffectEvent(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get("ask") !== "preview") return;
    url.searchParams.delete("ask");
    window.history.replaceState(null, "", url.pathname + url.search);
    send(PREVIEW_MESSAGE);
  });
  useEffect(() => {
    const timer = setTimeout(askOnce, 0);
    return () => clearTimeout(timer);
  }, []);

  // Only the newest preview, while Genie waits for an answer, gets the buttons.
  const activePreviewId = useMemo(() => {
    if (isBusy || last?.role !== "assistant") return null;
    let id: string | null = null;
    for (const p of last.parts) {
      if (!isToolPart(p)) continue;
      const preview = previewOf(p);
      if (preview) id = preview.confirmation_id;
      if (placedOf(p)) id = null;
    }
    return id;
  }, [isBusy, last]);

  function renderAssistant(m: GenieUIMessage): ReactNode[] {
    const ends = new Map<string, ToolEnd>();
    for (const p of m.parts) if (p.type === "data-tool-end" && p.id) ends.set(p.id, p.data);

    const tools = m.parts.filter((p): p is ToolPart => isToolPart(p) && toolName(p) !== "clarify");
    const seen = new Set<string>();
    const dishes: DishCardData[] = [];
    for (const p of tools)
      for (const d of dishesOf(p))
        if (!seen.has(d.dish_id)) {
          seen.add(d.dish_id);
          dishes.push(d);
        }

    // Dishes Genie's words name come first, so the visible cards match the text.
    const said = m.parts.map((p) => (p.type === "text" ? p.text : "")).join("\n");
    const cards = orderByMention(dishes, said);

    const out: ReactNode[] = [];
    // 1. Genie's words, 2. the cards its steps produced, 3. the MCP tools footer.
    m.parts.forEach((p: GeniePart, i) => {
      if (p.type === "text" && p.text.trim())
        out.push(
          <ChatMessageBubble key={`text-${i}`}>
            <Markdown isStreaming={status === "streaming" && m.id === last?.id}>{p.text}</Markdown>
          </ChatMessageBubble>,
        );
      else if (isToolPart(p) && toolName(p) === "clarify") {
        const question = (p.input as { question?: string } | undefined)?.question;
        if (question)
          out.push(
            <ChatMessageBubble key={`clarify-${i}`}>
              <Markdown>{question}</Markdown>
            </ChatMessageBubble>,
          );
      } else if (p.type === "data-notice")
        out.push(<Banner key={`notice-${i}`} status={NOTICE_STATUS[p.data.kind]} title={p.data.text} />);
    });
    if (cards.length)
      out.push(
        <DishCards
          key="dishes"
          dishes={cards}
          isDisabled={isBusy}
          hasReplies={m.id === last?.id && !isBusy}
          onSend={send}
        />,
      );
    for (const p of tools) {
      const preview = previewOf(p);
      if (preview)
        out.push(
          <PreviewCard
            key={`preview-${p.toolCallId}`}
            preview={preview}
            budget={profile.budget}
            isActive={preview.confirmation_id === activePreviewId && m.id === last?.id}
            onAnswer={send}
          />,
        );
      const placed = placedOf(p);
      if (placed)
        out.push(<OrderPlacedCard key={`placed-${p.toolCallId}`} order={placed} isDisabled={isBusy} onSend={send} />);
    }
    if (tools.length) out.push(<ToolTrace key="trace" parts={tools} ends={ends} isDebug={isDebug} />);
    return out;
  }

  function debugLine(m: GenieUIMessage): string | undefined {
    if (!isDebug) return undefined;
    const t = timings[m.id];
    if (!t) return undefined;
    return [`first word ${formatMs(t.firstVisibleMs)}`, t.totalMs !== undefined && `done in ${formatMs(t.totalMs)}`]
      .filter(Boolean)
      .join(", ");
  }

  const isThinking =
    status === "submitted" || (status === "streaming" && last?.role === "assistant" && !hasVisiblePart(last));

  const emptyState = (
    <VStack gap={5} hAlign="start" paddingBlock={6} paddingInline={6} aria-label="Start a chat">
      <HStack gap={4} vAlign="center" wrap="wrap">
        <Mascot size={96} label={null} />
        <VStack gap={1}>
          <Heading level={2}>
            {name ? `Hi ${name.split(/\s+/)[0]}! What are you craving?` : "Hi! What are you craving today?"}
          </Heading>
          <Text color="secondary">Tell me a dish, a mood or a budget, and I&apos;ll find something that fits.</Text>
        </VStack>
      </HStack>
      {usual && (
        <Token
          label={`🔁 Your usual: ${usual.dish} from ${usual.restaurant}?`}
          size="lg"
          color="green"
          onClick={() => send(usualMessage(usual))}
          isDisabled={isBusy}
        />
      )}
      <HStack gap={2} wrap="wrap" aria-label="Quick replies">
        {[...timeChips, ...QUICK_REPLIES].map((q) => (
          <Token key={q} label={q} size="lg" onClick={() => send(q)} isDisabled={isBusy} />
        ))}
      </HStack>
    </VStack>
  );

  return (
    <HStack gap={0} vAlign="stretch" className="genie-page">
      <VStack as="section" gap={3} hAlign="stretch" aria-label="Chat with Genie" className="genie-chat-col">
        <HStack gap={3} vAlign="center">
          <LogoMark size={40} />
          <VStack gap={0}>
            <Heading level={1}>Chat with Genie</Heading>
            <Text type="supporting" color="secondary">
              Your AI food assistant · {profile.city}
            </Text>
          </VStack>
        </HStack>
        <VStack className="genie-chat-frame" hAlign="stretch">
          <ChatLayout
            density="balanced"
            style={{ height: "100%" }}
            composer={
              <ChatComposer
                value={input}
                onChange={setInput}
                onSubmit={send}
                onStop={stop}
                isStopShown={isBusy}
                placeholder={mic.isListening ? "Listening… say what you'd like" : "Tell Genie what you'd like to eat…"}
                sendActions={
                  <VoiceControls
                    lang={voiceLang}
                    onToggleLang={toggleVoiceLang}
                    canListen={mic.isSupported}
                    isListening={mic.isListening}
                    onToggleMic={toggleMic}
                    isMicDisabled={isBusy}
                    canSpeak={speech.isSupported}
                    isSpeakerOn={speech.isOn}
                    onToggleSpeaker={speech.toggle}
                  />
                }
                status={
                  voiceProblem
                    ? { type: "warning", message: voiceProblem }
                    : error
                      ? { type: "error", message: "Genie could not answer. Please try again." }
                      : undefined
                }
              />
            }
            emptyState={emptyState}
          >
            {messages.length > 0 && (
              <ChatMessageList isStreaming={status === "streaming"} gap={4}>
                {messages.map((m) =>
                  m.role === "user" ? (
                    <ChatMessage key={m.id} sender="user" metadata={m.metadata?.at ? timeOf(m.metadata.at) : undefined}>
                      <ChatMessageBubble>{m.parts.map((p) => (p.type === "text" ? p.text : "")).join("")}</ChatMessageBubble>
                    </ChatMessage>
                  ) : !hasVisiblePart(m) ? null : (
                    <ChatMessage key={m.id} sender="assistant" name="Genie" avatar={genieAvatar} metadata={debugLine(m)}>
                      <VStack gap={3} hAlign="stretch" width="100%">
                        {renderAssistant(m)}
                      </VStack>
                    </ChatMessage>
                  ),
                )}
                {isThinking && (
                  <ChatMessage sender="assistant" name="Genie" avatar={genieAvatar}>
                    <Thinking />
                  </ChatMessage>
                )}
              </ChatMessageList>
            )}
          </ChatLayout>
        </VStack>
      </VStack>
      <CartRail profile={profile} isBusy={isBusy} onPreview={() => send(PREVIEW_MESSAGE)} />
    </HStack>
  );
}
