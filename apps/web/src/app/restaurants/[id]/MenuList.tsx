"use client";

import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { HStack, StackItem, VStack } from "@astryxdesign/core/Layout";
import { List, ListItem } from "@astryxdesign/core/List";
import { Text } from "@astryxdesign/core/Text";
import { Token } from "@astryxdesign/core/Token";
import type { MenuOutput } from "@twiggy/shared";
import { useState } from "react";
import { SpiceMeter, VegMark } from "@/app/chat/food-marks";
import { FoodPhoto } from "@/components/FoodPhoto";
import { useCart } from "@/lib/cart-store";
import { dishPhoto } from "@/lib/food-images";
import { blockedText } from "@/lib/safety";

type Dish = MenuOutput["dishes"][number];

/**
 * The menu as photo rows. "Add" goes through the REST cart, so the API's guardrails decide; dishes the API marks
 * as not allowed are greyed with the reason ("Contains peanut") and have no Add button.
 */
export function MenuList({
  menu,
  allergens,
}: {
  menu: MenuOutput;
  allergens: readonly string[];
}) {
  const { change, pendingDishId, lastError, clearError, cart } = useCart();
  const [added, setAdded] = useState<string | null>(null);
  const cuisine = menu.restaurant.cuisine;

  async function add(dish: Dish, replaceCart = false) {
    setAdded(null);
    if (await change(dish.dish_id, 1, "add", replaceCart)) setAdded(dish.name);
  }

  const failed = lastError && menu.dishes.find((d) => d.dish_id === lastError.dishId);
  return (
    <VStack gap={3} hAlign="stretch">
      {lastError && (
        <Banner
          status={lastError.code === "MULTI_RESTAURANT_CART" ? "warning" : "error"}
          title={lastError.text}
          description={
            lastError.code === "MULTI_RESTAURANT_CART" && cart?.restaurant
              ? `Your cart is from ${cart.restaurant.name}.`
              : undefined
          }
          endContent={
            lastError.code === "MULTI_RESTAURANT_CART" && failed ? (
              <Button label="Start a new cart" variant="primary" size="sm" onClick={() => add(failed, true)} />
            ) : undefined
          }
          isDismissable
          onDismiss={clearError}
        />
      )}
      <Text role="status" aria-live="polite" type="supporting" color="secondary">
        {added ? `Added ${added} to your cart.` : "\u00a0"}
      </Text>
      <Card padding={2} width="100%">
        <List edge="flush" aria-label="Menu">
          {menu.dishes.map((d) => {
            const reason = blockedText(d, allergens);
            return (
              <ListItem
                key={d.dish_id}
                startContent={
                  <StackItem style={{ width: "4.5rem", flexShrink: 0 }} className={reason ? "twiggy-blocked" : undefined}>
                    <FoodPhoto src={dishPhoto(d.name, cuisine)} alt="" ratio={1} sizes="72px" />
                  </StackItem>
                }
                label={d.name}
                description={
                  <HStack gap={2} vAlign="center" wrap="wrap">
                    <VegMark type={d.veg_type} />
                    <SpiceMeter level={d.spice_level} />
                    {d.eta_minutes !== undefined && (
                      <Text type="supporting" color="secondary">
                        {d.eta_minutes} min
                      </Text>
                    )}
                    {reason && <Token label={reason} color="red" size="sm" />}
                  </HStack>
                }
                endContent={
                  <HStack gap={3} vAlign="center">
                    <Text weight="bold" hasTabularNumbers>
                      ₹{d.price}
                    </Text>
                    {reason ? (
                      <Text type="supporting" color="secondary">
                        Not for you
                      </Text>
                    ) : (
                      <Button
                        label="Add"
                        aria-label={`Add ${d.name}`}
                        variant="secondary"
                        size="sm"
                        isLoading={pendingDishId === d.dish_id}
                        isDisabled={pendingDishId !== null}
                        onClick={() => add(d)}
                      />
                    )}
                  </HStack>
                }
              />
            );
          })}
        </List>
      </Card>
    </VStack>
  );
}
