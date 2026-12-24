"use client";

import { Badge } from "@astryxdesign/core/Badge";
import { Card } from "@astryxdesign/core/Card";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Heading, Text } from "@astryxdesign/core/Text";
import { OrderTracker } from "@/app/chat/OrderTracker";
import { shortOrderId } from "@/app/chat/tool-parts";
import { useCart } from "@/lib/cart-store";
import { CartContents } from "./CartContents";
import { type SafetyProfile, SafetyChecks } from "./SafetyChecks";

/**
 * The right rail (chat and menu pages): the active order's live tracker, the cart with steppers and the
 * safety checks. Without onPreview, "Preview order" hands over to Genie in /chat.
 */
export function CartRail({
  profile,
  isBusy = false,
  onPreview,
}: {
  profile: SafetyProfile;
  isBusy?: boolean;
  onPreview?: () => void;
}) {
  const { count, activeOrder } = useCart();
  return (
    <VStack as="aside" gap={3} hAlign="stretch" aria-label="Your cart" className="genie-rail">
      {activeOrder && (
        <Card padding={4} width="100%">
          <VStack gap={2} hAlign="stretch" aria-label="Your active order">
            <Text weight="bold">
              Order {shortOrderId(activeOrder.order_id)} · {activeOrder.restaurant.name}
            </Text>
            <OrderTracker orderId={activeOrder.order_id} isCompact />
          </VStack>
        </Card>
      )}
      <Card padding={4} width="100%">
        <VStack gap={3} hAlign="stretch">
          <HStack gap={2} vAlign="center">
            <Heading level={2}>Your cart</Heading>
            <Badge variant="orange" label={String(count)} aria-label={`${count} items`} />
          </HStack>
          <CartContents onPreview={onPreview} isBusy={isBusy} />
        </VStack>
      </Card>
      <SafetyChecks profile={profile} />
    </VStack>
  );
}
