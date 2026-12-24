"use client";

import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Divider } from "@astryxdesign/core/Divider";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { HStack, StackItem, VStack } from "@astryxdesign/core/Layout";
import { List, ListItem } from "@astryxdesign/core/List";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { Text } from "@astryxdesign/core/Text";
import type { CartView } from "@twiggy/shared";
import { FoodPhoto } from "@/components/FoodPhoto";
import { MinusIcon, PlusIcon, ScooterIcon } from "@/components/icons";
import { useCart } from "@/lib/cart-store";
import { dishPhoto } from "@/lib/food-images";

/**
 * The API's cart warnings are written for the agent (they name tools). Shown to people: tool hints are dropped and
 * "the user's" becomes "your".
 */
function forPeople(warning: string): string | null {
  if (/^place_order\b/.test(warning)) return null;
  return (
    warning
      .replace(/\s*preview_order will refuse this cart until it is fixed\.?$/, "")
      .replace(/the user's/g, "your")
      .trim() || null
  );
}

/** − qty + for one cart line. Each press is a REST cart change; the API's guardrails still decide. */
function Stepper({ item }: { item: CartView["items"][number] }) {
  const { change, pendingDishId } = useCart();
  const isBusy = pendingDishId === item.dish_id;
  return (
    <HStack gap={1} vAlign="center" role="group" aria-label={`Quantity of ${item.name}`}>
      <IconButton
        label={item.qty === 1 ? `Remove ${item.name}` : `One less ${item.name}`}
        icon={<Icon icon={MinusIcon} size="sm" />}
        size="sm"
        variant="secondary"
        isDisabled={isBusy}
        onClick={() => void change(item.dish_id, item.qty - 1, "set")}
      />
      <Text weight="semibold" hasTabularNumbers aria-live="polite">
        {item.qty}
      </Text>
      <IconButton
        label={`One more ${item.name}`}
        icon={<Icon icon={PlusIcon} size="sm" />}
        size="sm"
        variant="secondary"
        isDisabled={isBusy || item.qty >= 20}
        onClick={() => void change(item.dish_id, item.qty + 1, "set")}
      />
    </HStack>
  );
}

/**
 * The cart in four states: loading, error, empty and full. Full: photo rows with steppers, the total (the sum of
 * the items: there are no fees), the ETA and the preview button.
 */
export function CartContents({ onPreview, isBusy = false }: { onPreview?: () => void; isBusy?: boolean }) {
  const { cart, loadError, lastError } = useCart();
  if (loadError) return <Banner status="error" title={loadError} />;
  if (!cart)
    return (
      <VStack gap={2} hAlign="stretch" aria-label="Loading your cart">
        <Skeleton height="3rem" />
        <Skeleton height="3rem" />
      </VStack>
    );
  if (cart.items.length === 0)
    return (
      <VStack gap={1}>
        <Text weight="semibold">Your cart is empty.</Text>
        <Text type="supporting" color="secondary">
          Ask Genie for a dish, or tap Add on a menu. It shows up here with the total.
        </Text>
      </VStack>
    );
  return (
    <VStack gap={3} hAlign="stretch">
      {cart.restaurant && (
        <VStack gap={0.5}>
          <Text type="supporting" color="secondary">
            From
          </Text>
          <Text weight="bold">{cart.restaurant.name}</Text>
          {!cart.restaurant.is_open && (
            <Text type="supporting" style={{ color: "var(--color-text-error)" }}>
              Closed right now
            </Text>
          )}
        </VStack>
      )}
      <List density="compact" edge="flush" aria-label="Cart items">
        {cart.items.map((item) => (
          <ListItem
            key={item.dish_id}
            startContent={
              <StackItem style={{ width: "3.25rem", flexShrink: 0 }}>
                <FoodPhoto src={dishPhoto(item.name)} alt="" ratio={1} sizes="52px" />
              </StackItem>
            }
            label={item.name}
            description={`${item.qty} × ₹${item.unit_price}${item.qty > 1 ? ` = ₹${item.line_total}` : ""}`}
            endContent={<Stepper item={item} />}
          />
        ))}
      </List>
      {lastError && cart.items.some((i) => i.dish_id === lastError.dishId) && (
        <Banner status="warning" title={lastError.text} />
      )}
      <Divider />
      <HStack hAlign="between" vAlign="center">
        <Text weight="bold" size="lg">
          Total
        </Text>
        <Text weight="bold" size="lg" hasTabularNumbers>
          ₹{cart.total}
        </Text>
      </HStack>
      <Text type="supporting" color="secondary">
        The sum of your items. No delivery or platform fees.
      </Text>
      {cart.eta_minutes !== undefined && (
        <Card variant="yellow" padding={3} width="100%">
          <HStack gap={3} vAlign="center">
            <Icon icon={ScooterIcon} size="md" color="orange" />
            <VStack gap={0}>
              <Text type="supporting" color="secondary">
                Estimated delivery
              </Text>
              <Text weight="bold">Arrives in about {cart.eta_minutes} min</Text>
            </VStack>
          </HStack>
        </Card>
      )}
      {cart.warnings.flatMap((w) => {
        const text = forPeople(w);
        return text ? [<Banner key={w} status="warning" title={text} />] : [];
      })}
      {onPreview ? (
        <Button label="Preview order" variant="primary" size="lg" width="100%" isDisabled={isBusy} onClick={onPreview} />
      ) : (
        <Button label="Preview order with Genie" variant="primary" size="lg" width="100%" href="/chat?ask=preview" />
      )}
    </VStack>
  );
}
