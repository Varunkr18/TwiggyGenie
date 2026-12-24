import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { List, ListItem } from "@astryxdesign/core/List";
import { Heading, Text } from "@astryxdesign/core/Text";
import { Token } from "@astryxdesign/core/Token";
import type { OrderList, OrderStatus, OrderSummary } from "@twiggy/shared";
import { OrderTracker } from "@/app/chat/OrderTracker";
import { shortOrderId } from "@/app/chat/tool-parts";
import { AppFrame } from "@/components/AppFrame";
import { FoodPhoto } from "@/components/FoodPhoto";
import { dishPhoto } from "@/lib/food-images";
import { callApi } from "@/lib/server/api";
import { requireSession } from "@/lib/server/session";

export const metadata = { title: "My orders · Twiggy Genie" };

const STATUS: Record<OrderStatus, { label: string; color: "orange" | "blue" | "green" | "red" | "default" }> = {
  PLACED: { label: "Placed", color: "orange" },
  ACCEPTED: { label: "Accepted", color: "orange" },
  PREPARING: { label: "Preparing", color: "orange" },
  OUT_FOR_DELIVERY: { label: "Out for delivery", color: "blue" },
  DELIVERED: { label: "Delivered", color: "green" },
  CANCELLED: { label: "Cancelled", color: "red" },
};
const isActive = (o: OrderSummary) => o.status !== "DELIVERED" && o.status !== "CANCELLED";

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });

/** The user's orders (GET /api/orders, filtered by user on the API): live tracking for active ones, then history. */
export default async function OrdersPage() {
  const { token, name, profile } = await requireSession();
  const res = await callApi<OrderList>("/api/orders", { token });
  const orders = res.ok ? res.body.orders : null;
  const active = orders?.filter(isActive) ?? [];
  const past = orders?.filter((o) => !isActive(o)) ?? [];

  return (
    <AppFrame section="orders" name={name} profile={profile}>
      <VStack as="section" gap={5} hAlign="stretch" className="twiggy-page" aria-label="My orders">
        <VStack gap={1}>
          <Heading level={1}>My orders</Heading>
          <Text color="secondary">Totals are the sum of the items. There are no delivery or platform fees.</Text>
        </VStack>
        {!orders ? (
          <Banner status="error" title="Could not load your orders. Refresh the page in a moment." />
        ) : orders.length === 0 ? (
          <EmptyState
            title="No orders yet"
            description="Ask Genie for something to eat, or browse restaurants."
            actions={
              <HStack gap={2}>
                <Button label="Chat with Genie" variant="primary" href="/chat" />
                <Button label="Browse restaurants" variant="secondary" href="/restaurants" />
              </HStack>
            }
          />
        ) : (
          <>
            {active.map((o) => (
              <Card key={o.order_id} padding={4} width="100%">
                <VStack gap={3} hAlign="stretch" aria-label={`Active order ${shortOrderId(o.order_id)}`}>
                  <VStack gap={0.5}>
                    <Heading level={2}>{o.restaurant.name}</Heading>
                    <HStack gap={3} wrap="wrap">
                      <Text color="secondary">Order {shortOrderId(o.order_id)}</Text>
                      <Text color="secondary" hasTabularNumbers>
                        ₹{o.total}
                      </Text>
                      <Text color="secondary">Placed {when(o.placed_at)}</Text>
                    </HStack>
                  </VStack>
                  <Text color="secondary">{o.items.map((i) => `${i.qty} × ${i.name}`).join(", ")}</Text>
                  <OrderTracker orderId={o.order_id} />
                </VStack>
              </Card>
            ))}
            <VStack gap={2} hAlign="stretch">
              <Heading level={2}>Past orders</Heading>
              {past.length === 0 ? (
                <Text color="secondary">Delivered and cancelled orders show up here.</Text>
              ) : (
                <Card padding={2} width="100%">
                  <List edge="flush" aria-label="Past orders">
                    {past.map((o) => {
                      const s = STATUS[o.status];
                      return (
                        <ListItem
                          key={o.order_id}
                          startContent={
                            <VStack style={{ width: "3.5rem", flexShrink: 0 }}>
                              <FoodPhoto src={dishPhoto(o.items[0]?.name ?? "")} alt="" ratio={1} sizes="56px" />
                            </VStack>
                          }
                          label={`${o.restaurant.name} · ${shortOrderId(o.order_id)}`}
                          description={`${o.items.map((i) => `${i.qty} × ${i.name}`).join(", ")} · ${when(o.placed_at)}`}
                          endContent={
                            <HStack gap={3} vAlign="center">
                              <Token size="sm" color={s.color} label={s.label} />
                              <Text weight="bold" hasTabularNumbers>
                                ₹{o.total}
                              </Text>
                            </HStack>
                          }
                        />
                      );
                    })}
                  </List>
                </Card>
              )}
            </VStack>
          </>
        )}
      </VStack>
    </AppFrame>
  );
}
