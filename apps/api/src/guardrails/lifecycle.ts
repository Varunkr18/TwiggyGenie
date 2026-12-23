// Order lifecycle, worked out from placed_at (docs/PLAN.md section 7). No scheduler.
import type { OrderStatus } from "@twiggy/shared";
import { type Violation, violation } from "./types.js";

export interface LifecycleOrder {
  placedAt: Date;
  prepMinutes: number;
  etaMinutes: number;
  cancelledAt: Date | null;
}

export interface TimelineStep {
  status: OrderStatus;
  at: Date;
  done: boolean;
}

const MINUTE = 60_000;

/** Minutes after placed_at: ACCEPTED +1, PREPARING +2, OUT_FOR_DELIVERY +prep, DELIVERED +eta. */
function offsets(order: LifecycleOrder): [OrderStatus, number][] {
  if (!(order.prepMinutes > 2))
    throw new Error(
      `prep_minutes must be > 2 for the lifecycle (got ${order.prepMinutes})`,
    );
  if (!(order.etaMinutes > order.prepMinutes))
    throw new Error("eta_minutes must be greater than prep_minutes");
  return [
    ["PLACED", 0],
    ["ACCEPTED", 1],
    ["PREPARING", 2],
    ["OUT_FOR_DELIVERY", order.prepMinutes],
    ["DELIVERED", order.etaMinutes],
  ];
}

/** Every step with its time. SIM_SPEED > 1 makes the timeline run faster. A cancelled order stops at CANCELLED. */
export function timeline(
  order: LifecycleOrder,
  now: Date,
  simSpeed = 1,
): TimelineStep[] {
  const at = (min: number) =>
    new Date(order.placedAt.getTime() + (min * MINUTE) / simSpeed);
  const steps = offsets(order).map(([status, min]) => ({
    status,
    at: at(min),
  }));
  if (order.cancelledAt) {
    const cancelled = order.cancelledAt;
    return [
      ...steps
        .filter((s) => s.at.getTime() <= cancelled.getTime())
        .map((s) => ({ ...s, done: true })),
      { status: "CANCELLED", at: cancelled, done: true },
    ];
  }
  return steps.map((s) => ({ ...s, done: s.at.getTime() <= now.getTime() }));
}

export function statusAt(
  order: LifecycleOrder,
  now: Date,
  simSpeed = 1,
): OrderStatus {
  if (order.cancelledAt) return "CANCELLED";
  const done = timeline(order, now, simSpeed).filter((s) => s.done);
  return done[done.length - 1]?.status ?? "PLACED";
}

/**
 * Whole order minutes until delivery; 0 once delivered or cancelled. Counted in the same minutes as eta_minutes
 * at any SIM_SPEED: right after placing it equals eta_minutes, and it reaches 0 at DELIVERED.
 */
export function etaRemainingMinutes(
  order: LifecycleOrder,
  now: Date,
  simSpeed = 1,
): number {
  if (order.cancelledAt) return 0;
  const elapsedOrderMinutes =
    ((now.getTime() - order.placedAt.getTime()) * simSpeed) / MINUTE;
  return Math.max(0, Math.ceil(order.etaMinutes - elapsedOrderMinutes));
}

const CANCELLABLE: OrderStatus[] = ["PLACED", "ACCEPTED", "PREPARING"];

/** Cancel is allowed only before OUT_FOR_DELIVERY. (Already CANCELLED is handled by the caller.) */
export function cancelViolation(
  orderId: string,
  status: OrderStatus,
): Violation | null {
  if (CANCELLABLE.includes(status)) return null;
  return violation(
    "CANNOT_CANCEL",
    `Order ${orderId} is ${status} and can no longer be cancelled (only before OUT_FOR_DELIVERY). ` +
      "Tell the user; use track_order to follow it.",
  );
}
