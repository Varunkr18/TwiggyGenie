"use client";

import { Banner } from "@astryxdesign/core/Banner";
import { Icon } from "@astryxdesign/core/Icon";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Step, Stepper } from "@astryxdesign/core/Stepper";
import { Text } from "@astryxdesign/core/Text";
import type { OrderStatus } from "@twiggy/shared";
import { useSyncExternalStore } from "react";
import { type TrackedOrder, useOrderStream } from "@/lib/order-stream";

const STEPS: { status: OrderStatus; label: string }[] = [
  { status: "PLACED", label: "Placed" },
  { status: "ACCEPTED", label: "Accepted" },
  { status: "PREPARING", label: "Preparing" },
  { status: "OUT_FOR_DELIVERY", label: "Out for delivery" },
  { status: "DELIVERED", label: "Delivered" },
];

// One shared one-second clock for every countdown on the page.
let clockNow = 0;
const clockListeners = new Set<() => void>();
let clockTimer: ReturnType<typeof setInterval> | null = null;
function subscribeClock(listener: () => void) {
  clockListeners.add(listener);
  if (!clockTimer) {
    clockNow = Date.now();
    clockTimer = setInterval(() => {
      clockNow = Date.now();
      for (const l of clockListeners) l();
    }, 1_000);
  }
  return () => {
    clockListeners.delete(listener);
    if (clockListeners.size === 0 && clockTimer) {
      clearInterval(clockTimer);
      clockTimer = null;
    }
  };
}
const useNow = () =>
  useSyncExternalStore(
    subscribeClock,
    () => clockNow,
    () => 0,
  );

const two = (n: number) => String(n).padStart(2, "0");
function countdown(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${two(s % 60)}`;
}

const timeOf = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

/** The current step index; DELIVERED marks every step done. */
function activeStepOf(order: TrackedOrder): number {
  if (order.status === "DELIVERED") return STEPS.length;
  return Math.max(0, STEPS.findIndex((s) => s.status === order.status));
}

/** The ETA line: a live mm:ss countdown to the delivery time, or when it was delivered. */
function EtaLine({ order, skewMs }: { order: TrackedOrder; skewMs: number }) {
  const now = useNow();
  const deliveredAt = order.timeline.find((s) => s.status === "DELIVERED")?.at;
  if (order.status === "DELIVERED")
    return (
      <HStack gap={2} vAlign="center">
        <Icon icon="success" color="success" size="sm" />
        <Text weight="semibold">Delivered{deliveredAt ? ` at ${timeOf(deliveredAt)}` : ""}. Enjoy your meal!</Text>
      </HStack>
    );
  const left = deliveredAt && now ? Date.parse(deliveredAt) - (now + skewMs) : null;
  return (
    <HStack gap={2} vAlign="center">
      <Icon icon="clock" size="sm" color="secondary" />
      <Text hasTabularNumbers aria-live="off">
        {left === null ? `Arriving in about ${order.eta_remaining_minutes} min` : `Arriving in ${countdown(left)}`}
      </Text>
    </HStack>
  );
}

/** Live tracker for one order: a 5-step timeline with the current step highlighted and the ETA counting down. */
export function OrderTracker({ orderId, isCompact = false }: { orderId: string; isCompact?: boolean }) {
  const { order, skewMs, isReconnecting, error } = useOrderStream(orderId);
  if (!order)
    return error ? (
      <Banner status="warning" title={error} />
    ) : (
      <Text type="supporting" color="secondary">
        Connecting to live tracking…
      </Text>
    );
  if (order.status === "CANCELLED")
    return (
      <HStack gap={2} vAlign="center" aria-label="Order status">
        <Icon icon="error" color="error" size="sm" />
        <Text weight="semibold">This order was cancelled.</Text>
      </HStack>
    );
  const current = STEPS[activeStepOf(order)];
  return (
    <VStack gap={2} hAlign="stretch" aria-label="Live order tracking" data-status={order.status}>
      <Text role="status" aria-live="polite" weight="semibold">
        {current ? current.label : "Delivered"}
      </Text>
      <Stepper
        activeStep={activeStepOf(order)}
        label="Order progress"
        density="compact"
        indicatorPosition="on-track"
        horizontalOptions={{ minimumStepWidth: isCompact ? 200 : 84, collapsedVariant: "hiddenLabel" }}
      >
        {STEPS.map((s, i) => (
          <Step key={s.status} step={i} label={s.label} />
        ))}
      </Stepper>
      <EtaLine order={order} skewMs={skewMs} />
      {isReconnecting && (
        <Text type="supporting" color="secondary">
          Reconnecting…
        </Text>
      )}
    </VStack>
  );
}
