"use client";

import { Card } from "@astryxdesign/core/Card";
import { Icon } from "@astryxdesign/core/Icon";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Heading, Text } from "@astryxdesign/core/Text";
import { Token } from "@astryxdesign/core/Token";
import { TRACK_ORDER } from "@/lib/chat-types";
import { OrderTracker } from "./OrderTracker";
import { shortOrderId } from "./tool-parts";

/** Shown after place_order succeeds: the short order id and a live tracker (G3); the chip asks Genie as well. */
export function OrderPlacedCard({
  order,
  isDisabled,
  onSend,
}: {
  order: { order_id: string; total: number; eta_minutes: number };
  isDisabled: boolean;
  onSend: (text: string) => void;
}) {
  return (
    <Card padding={4} width="100%" maxWidth="34rem" aria-label="Order placed">
      <VStack gap={2}>
        <HStack gap={2} vAlign="center">
          <Icon icon="success" color="success" size="md" />
          <Heading level={3}>Order placed</Heading>
        </HStack>
        <Text>
          Order {shortOrderId(order.order_id)}, ₹{order.total}.
        </Text>
        <OrderTracker orderId={order.order_id} />
        <HStack>
          <Token label="Track order" icon={<Icon icon="clock" size="xsm" />} isDisabled={isDisabled} onClick={() => onSend(TRACK_ORDER)} />
        </HStack>
      </VStack>
    </Card>
  );
}
