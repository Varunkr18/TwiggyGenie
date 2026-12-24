"use client";

import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { BottomSheet } from "@astryxdesign/core/BottomSheet";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Divider } from "@astryxdesign/core/Divider";
import { Icon } from "@astryxdesign/core/Icon";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { List, ListItem } from "@astryxdesign/core/List";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { Heading, Text } from "@astryxdesign/core/Text";
import type { CartView, OrderSummary } from "@twiggy/shared";
import { useEffect, useState } from "react";
import { OrderTracker } from "./OrderTracker";
import { shortOrderId } from "./tool-parts";

/**
 * The API's cart warnings are written for the agent (they name tools). The panel shows them to the person:
 * tool hints are dropped and "the user's" becomes "your".
 */
function forPeople(warning: string): string | null {
  if (/^place_order\b/.test(warning)) return null;
  return warning
    .replace(/\s*preview_order will refuse this cart until it is fixed\.?$/, "")
    .replace(/the user's/g, "your")
    .trim() || null;
}

/** The cart's contents in four states: loading, error, empty and full. */
function CartContents({ cart, error }: { cart: CartView | null; error: string | null }) {
  if (error) return <Banner status="error" title={error} />;
  if (!cart)
    return (
      <VStack gap={2} hAlign="stretch" aria-label="Loading your cart">
        <Skeleton height="1.25rem" width="60%" />
        <Skeleton height="1.25rem" />
        <Skeleton height="1.25rem" />
      </VStack>
    );
  if (cart.items.length === 0)
    return (
      <VStack gap={1}>
        <Text weight="semibold">Your cart is empty.</Text>
        <Text type="supporting" color="secondary">
          Ask Genie for a dish, or tap Add on one it finds. It shows up here with the total.
        </Text>
      </VStack>
    );
  return (
    <VStack gap={3} hAlign="stretch">
      {cart.restaurant && (
        <VStack gap={0.5}>
          <Text weight="semibold">{cart.restaurant.name}</Text>
          {!cart.restaurant.is_open && (
            <Text type="supporting" color="secondary">
              Closed right now
            </Text>
          )}
        </VStack>
      )}
      <List density="compact" edge="flush" aria-label="Cart items">
        {cart.items.map((item) => (
          <ListItem
            key={item.dish_id}
            label={`${item.qty} × ${item.name}`}
            description={item.qty > 1 ? `₹${item.unit_price} each` : undefined}
            endContent={<Text hasTabularNumbers>₹{item.line_total}</Text>}
          />
        ))}
      </List>
      <Divider />
      <HStack hAlign="between" vAlign="center">
        <Text weight="bold">Total</Text>
        <Text weight="bold" hasTabularNumbers>
          ₹{cart.total}
        </Text>
      </HStack>
      {cart.eta_minutes !== undefined && (
        <HStack gap={2} vAlign="center">
          <Icon icon="clock" size="sm" color="secondary" />
          <Text type="supporting" color="secondary">
            Arrives in about {cart.eta_minutes} min
          </Text>
        </HStack>
      )}
      {cart.warnings.flatMap((w) => {
        const text = forPeople(w);
        return text ? [<Banner key={w} status="warning" title={text} />] : [];
      })}
    </VStack>
  );
}

/** The order on its way (if any), with the same live tracker as the chat card. */
function ActiveOrder({ order }: { order: OrderSummary }) {
  return (
    <VStack gap={2} hAlign="stretch" aria-label="Your active order">
      <Text weight="semibold">
        Order {shortOrderId(order.order_id)} · {order.restaurant.name}
      </Text>
      <OrderTracker orderId={order.order_id} isCompact />
    </VStack>
  );
}

/**
 * The live cart. It re-fetches whenever refreshKey changes (after a cart-changing tool call ends).
 * Wide screens: a side panel. Phones: a bar under the chat that opens the cart in a bottom sheet.
 */
export function CartPanel({ refreshKey }: { refreshKey: number }) {
  const [cart, setCart] = useState<CartView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isSheetOpen, setIsSheetOpen] = useState(false);
  const [activeOrder, setActiveOrder] = useState<OrderSummary | null>(null);

  // The active order: loaded on mount and after a cart-changing tool (place_order, cancel_order).
  useEffect(() => {
    let isCurrent = true;
    fetch("/api/orders/active", { cache: "no-store" })
      .then((res) => (res.ok ? (res.json() as Promise<{ order: OrderSummary | null }>) : null))
      .then((body) => isCurrent && body && setActiveOrder(body.order))
      .catch(() => undefined);
    return () => {
      isCurrent = false;
    };
  }, [refreshKey]);

  useEffect(() => {
    let isCurrent = true;
    fetch("/api/cart", { cache: "no-store" })
      .then(async (res) => {
        const body = (await res.json().catch(() => null)) as (CartView & { message?: string }) | null;
        if (!isCurrent) return;
        if (!res.ok || !body) {
          setError(body?.message ?? "Could not load your cart.");
          return;
        }
        setCart(body);
        setError(null);
      })
      .catch(() => isCurrent && setError("Could not load your cart. Check your connection."));
    return () => {
      isCurrent = false;
    };
  }, [refreshKey]);

  const count = cart?.items.reduce((n, i) => n + i.qty, 0) ?? 0;
  const barLabel = count
    ? `View cart, ${count} ${count === 1 ? "item" : "items"}, ₹${cart?.total ?? 0}`
    : "View cart, empty";
  return (
    <>
      <VStack as="aside" gap={3} hAlign="stretch" aria-label="Your cart" className="genie-cart-aside">
        <HStack gap={2} vAlign="center">
          <Heading level={2}>Your cart</Heading>
          <Badge label={String(count)} aria-label={`${count} items`} />
        </HStack>
        {activeOrder && (
          <Card padding={4} width="100%">
            <ActiveOrder order={activeOrder} />
          </Card>
        )}
        <Card padding={4} width="100%">
          <CartContents cart={cart} error={error} />
        </Card>
      </VStack>
      <HStack className="genie-cart-bar" paddingBlock={2}>
        <Button
          label={barLabel}
          variant={count ? "primary" : "secondary"}
          width="100%"
          onClick={() => setIsSheetOpen(true)}
        />
      </HStack>
      <BottomSheet label="Your cart" isOpen={isSheetOpen} onOpenChange={setIsSheetOpen} padding={4} height="hug">
        <VStack gap={3} hAlign="stretch">
          {activeOrder && <ActiveOrder order={activeOrder} />}
          <Heading level={2}>Your cart</Heading>
          <CartContents cart={cart} error={error} />
        </VStack>
      </BottomSheet>
    </>
  );
}
