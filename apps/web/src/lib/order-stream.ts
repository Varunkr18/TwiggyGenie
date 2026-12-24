"use client";
// Live order tracking in the browser: one shared EventSource per order (the chat card and the cart panel use the
// same one). EventSource reconnects by itself when a ~240 s stream ends; it is closed for good on `done` or when
// nobody watches the order any more.
import type { OrderStatus } from "@twiggy/shared";
import { useCallback, useSyncExternalStore } from "react";

export interface TrackedOrder {
  order_id: string;
  status: OrderStatus;
  restaurant: { restaurant_id: string; name: string };
  total: number;
  eta_minutes: number;
  eta_remaining_minutes: number;
  timeline: { status: OrderStatus; at: string; done: boolean }[];
  /** Server time when the event was sent. */
  server_now: string;
}

export interface OrderStreamState {
  order: TrackedOrder | null;
  /** Server clock minus browser clock (ms), from the latest event. */
  skewMs: number;
  isFinal: boolean;
  isReconnecting: boolean;
  error: string | null;
}

interface Entry {
  state: OrderStreamState;
  listeners: Set<() => void>;
  source: EventSource | null;
  closeTimer: ReturnType<typeof setTimeout> | null;
}

const EMPTY: OrderStreamState = { order: null, skewMs: 0, isFinal: false, isReconnecting: false, error: null };
const entries = new Map<string, Entry>();

function update(entry: Entry, patch: Partial<OrderStreamState>) {
  entry.state = { ...entry.state, ...patch };
  for (const l of entry.listeners) l();
}

function open(orderId: string, entry: Entry) {
  if (entry.source || entry.state.isFinal) return;
  const source = new EventSource(`/api/orders/${encodeURIComponent(orderId)}/stream`);
  entry.source = source;
  source.addEventListener("status", (e) => {
    const order = JSON.parse((e as MessageEvent<string>).data) as TrackedOrder;
    update(entry, { order, skewMs: Date.parse(order.server_now) - Date.now(), isReconnecting: false, error: null });
  });
  source.addEventListener("done", () => {
    source.close();
    entry.source = null;
    update(entry, { isFinal: true, isReconnecting: false });
  });
  source.onerror = () => {
    // CONNECTING: the stream ended (or blipped) and the browser retries by itself. CLOSED: it gave up (for
    // example a 404 for someone else's order), so stop.
    if (source.readyState === EventSource.CLOSED) {
      entry.source = null;
      update(entry, { isReconnecting: false, error: "Live tracking stopped. Ask Genie to track your order." });
    } else update(entry, { isReconnecting: true });
  };
}

function subscribe(orderId: string, listener: () => void): () => void {
  let entry = entries.get(orderId);
  if (!entry) entries.set(orderId, (entry = { state: EMPTY, listeners: new Set(), source: null, closeTimer: null }));
  const e = entry;
  e.listeners.add(listener);
  if (e.closeTimer) clearTimeout(e.closeTimer);
  e.closeTimer = null;
  open(orderId, e);
  return () => {
    e.listeners.delete(listener);
    if (e.listeners.size > 0) return;
    // A short grace period, so a re-render or a card moving between panels does not reopen the stream.
    e.closeTimer = setTimeout(() => {
      e.source?.close();
      e.source = null;
    }, 2_000);
  };
}

/** The live state of one order. */
export function useOrderStream(orderId: string): OrderStreamState {
  const sub = useCallback((l: () => void) => subscribe(orderId, l), [orderId]);
  return useSyncExternalStore(
    sub,
    () => entries.get(orderId)?.state ?? EMPTY,
    () => EMPTY,
  );
}
