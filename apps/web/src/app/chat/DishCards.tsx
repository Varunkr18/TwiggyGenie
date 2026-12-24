"use client";

import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Grid } from "@astryxdesign/core/Grid";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Text } from "@astryxdesign/core/Text";
import { useState } from "react";
import { SpiceMeter, VegMark } from "./food-marks";
import type { DishCardData } from "./tool-parts";

const FIRST = 5;

/** The message an Add button sends: every add still goes through Genie and its gate. */
export const addMessage = (d: Pick<DishCardData, "name" | "dish_id">) => `Add ${d.name} (${d.dish_id})`;

/** Search results as cards: name, restaurant, price, ETA, spice and the food mark, with an Add button. */
export function DishCards({
  dishes,
  isDisabled,
  onSend,
}: {
  dishes: DishCardData[];
  isDisabled: boolean;
  onSend: (text: string) => void;
}) {
  const [isAll, setIsAll] = useState(false);
  const shown = isAll ? dishes : dishes.slice(0, FIRST);
  return (
    <VStack gap={2} hAlign="stretch" aria-label="Dishes Genie found">
      <Grid columns={{ minWidth: 260, repeat: "fill" }} gap={2}>
        {shown.map((d) => (
          <Card key={d.dish_id} padding={3} width="100%" aria-label={d.name}>
            <HStack gap={3} vAlign="center" hAlign="between">
              <HStack gap={2} vAlign="start" style={{ minWidth: 0 }}>
                <VegMark type={d.veg_type} />
                <VStack gap={0.5} style={{ minWidth: 0 }}>
                  <Text weight="semibold" maxLines={1}>
                    {d.name}
                  </Text>
                  <Text type="supporting" color="secondary" maxLines={1}>
                    {d.restaurant}, {d.eta_minutes} min
                  </Text>
                  <SpiceMeter level={d.spice_level} />
                </VStack>
              </HStack>
              <VStack gap={1.5} hAlign="end">
                <Text weight="bold" hasTabularNumbers>
                  ₹{d.price}
                </Text>
                <Button
                  label={`Add ${d.name}`}
                  size="sm"
                  variant="secondary"
                  isDisabled={isDisabled}
                  onClick={() => onSend(addMessage(d))}
                >
                  Add
                </Button>
              </VStack>
            </HStack>
          </Card>
        ))}
      </Grid>
      {dishes.length > FIRST && (
        <HStack>
          <Button
            label={isAll ? "Show fewer" : `Show ${dishes.length - FIRST} more`}
            variant="ghost"
            size="sm"
            onClick={() => setIsAll((v) => !v)}
          />
        </HStack>
      )}
    </VStack>
  );
}
