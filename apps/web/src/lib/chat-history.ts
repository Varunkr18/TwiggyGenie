"use client";
// The chat history per browser tab (sessionStorage): it survives a reload and is cleared on logout. The key
// includes a hash of the session, so another login in the same tab starts a fresh chat.
import { type GenieUIMessage, HISTORY_PREFIX } from "./chat-types";
/** Older messages are dropped (the server only reads the last ones anyway). */
const MAX_STORED = 60;

/** Read once per key and page load, so the value is stable for useSyncExternalStore. */
const loaded = new Map<string, GenieUIMessage[]>();

export function loadHistory(key: string): GenieUIMessage[] {
  const cached = loaded.get(key);
  if (cached) return cached;
  let messages: GenieUIMessage[] = [];
  try {
    const raw = window.sessionStorage.getItem(key);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (Array.isArray(parsed)) messages = parsed as GenieUIMessage[];
    // Another session's chat in this tab is never shown again.
    for (let i = window.sessionStorage.length - 1; i >= 0; i--) {
      const k = window.sessionStorage.key(i);
      if (k?.startsWith(HISTORY_PREFIX) && k !== key) window.sessionStorage.removeItem(k);
    }
  } catch {
    messages = [];
  }
  loaded.set(key, messages);
  return messages;
}

/** Set on logout: the page is leaving, so its pagehide save must not write the chat back. */
let isCleared = false;

export function saveHistory(key: string, messages: GenieUIMessage[]): void {
  if (isCleared) return;
  const kept = messages.slice(-MAX_STORED);
  // A remount in the same page load (the app shell switches its phone/desktop layout) starts from this, not from
  // what was stored when the page loaded.
  loaded.set(key, kept);
  try {
    window.sessionStorage.setItem(key, JSON.stringify(kept));
  } catch {
    // Storage full or blocked: the chat still works, it just won't survive a reload.
  }
}

export function clearHistory(): void {
  isCleared = true;
  try {
    for (let i = window.sessionStorage.length - 1; i >= 0; i--) {
      const k = window.sessionStorage.key(i);
      if (k?.startsWith(HISTORY_PREFIX)) window.sessionStorage.removeItem(k);
    }
  } catch {
    // Nothing to clear.
  }
  loaded.clear();
}
