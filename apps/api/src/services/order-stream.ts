// Live order tracking (G3): the order's status pushed over Server-Sent Events. Status comes from the timestamps
// (guardrails/lifecycle.ts), so there is no scheduler: the stream re-reads the order at each step boundary (or every
// heartbeat, which also catches a cancel) and sends it. One stream lasts at most STREAM_MAX_MS, then closes; the
// browser's EventSource reconnects by itself (the `retry` line sets the delay).
import type { OrderDetail, OrderStatus } from "@twiggy/shared";
import type { AuthUser } from "../users/service.js";
import type { CommerceDeps } from "./context.js";
import { trackOrder } from "./orders.js";

/** Below Vercel's 300 s function limit, with room to spare. */
export const STREAM_MAX_MS = 240_000;
export const STREAM_HEARTBEAT_MS = 15_000;
export const STREAM_RETRY_MS = 2_000;
/** Wake up a little after a step's time, so the re-read sees it as done. */
const STEP_SLACK_MS = 250;

const FINAL: readonly OrderStatus[] = ["DELIVERED", "CANCELLED"];
export const isFinalStatus = (s: OrderStatus) => FINAL.includes(s);

export interface OrderStreamIO {
  send(event: "status" | "done", data: unknown): void;
  sleep(ms: number): Promise<void>;
  isClosed(): boolean;
  maxMs?: number;
  heartbeatMs?: number;
}

/** What one `status` event carries: the track_order output plus the server time (the browser corrects its clock). */
export type OrderStreamEvent = OrderDetail & { server_now: string };

/**
 * Sends `status` events until the order is DELIVERED or CANCELLED (then one `done` event), the stream reaches
 * maxMs, or the client goes away. `first` is the already-loaded order (the route loads it before the headers, so
 * an unknown id is a normal JSON error).
 */
export async function streamOrder(
  deps: CommerceDeps,
  user: AuthUser,
  orderId: string,
  first: OrderDetail,
  io: OrderStreamIO,
): Promise<void> {
  const maxMs = io.maxMs ?? STREAM_MAX_MS;
  const heartbeatMs = io.heartbeatMs ?? STREAM_HEARTBEAT_MS;
  const started = deps.now().getTime();
  let detail = first;
  for (;;) {
    const now = deps.now().getTime();
    io.send("status", { ...detail, server_now: new Date(now).toISOString() } satisfies OrderStreamEvent);
    if (isFinalStatus(detail.status)) {
      io.send("done", { order_id: detail.order_id, status: detail.status });
      return;
    }
    const left = maxMs - (now - started);
    if (left <= 0) return;
    const next = detail.timeline.find((s) => !s.done);
    const untilNext = next ? Date.parse(next.at) - now + STEP_SLACK_MS : heartbeatMs;
    await io.sleep(Math.max(STEP_SLACK_MS, Math.min(untilNext, heartbeatMs, left)));
    if (io.isClosed()) return;
    if (deps.now().getTime() - started >= maxMs) return;
    detail = await trackOrder(deps, user, orderId);
  }
}
