"use client";

import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Grid } from "@astryxdesign/core/Grid";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { HStack, StackItem, VStack } from "@astryxdesign/core/Layout";
import { List, ListItem } from "@astryxdesign/core/List";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Text } from "@astryxdesign/core/Text";
import { Token } from "@astryxdesign/core/Token";
import { useState } from "react";
import { FoodPhoto } from "@/components/FoodPhoto";
import { PlusIcon } from "@/components/icons";
import { dishPhoto } from "@/lib/food-images";
import { SpiceMeter, VegMark } from "./food-marks";
import type { DishCardData } from "./tool-parts";

const FIRST = 6;

/** The message an Add button sends: every add from the chat still goes through Genie and its gate. */
export const addMessage = (d: Pick<DishCardData, "name" | "dish_id">) => `Add ${d.name} (${d.dish_id})`;
/** "Add all": only offered when every shown dish is from one restaurant (a cart holds one restaurant). */
export const addAllMessage = (ds: Pick<DishCardData, "name" | "dish_id">[]) =>
  `Add all of these: ${ds.map((d) => `${d.name} (${d.dish_id})`).join(", ")}`;
export const MORE_OPTIONS = "Show me more options";

function AddButton({ dish, isDisabled, onSend }: { dish: DishCardData; isDisabled: boolean; onSend: (t: string) => void }) {
  return (
    <IconButton
      label={`Add ${dish.name}`}
      tooltip="Ask Genie to add it"
      icon={<Icon icon={PlusIcon} size="sm" />}
      size="sm"
      variant="primary"
      isDisabled={isDisabled}
      onClick={() => onSend(addMessage(dish))}
    />
  );
}

function PhotoCard({ dish, isDisabled, onSend }: { dish: DishCardData; isDisabled: boolean; onSend: (t: string) => void }) {
  return (
    <Card padding={0} width="100%" aria-label={dish.name}>
      <VStack gap={0} hAlign="stretch">
        <FoodPhoto
          src={dishPhoto(dish.name)}
          alt=""
          ratio={4 / 3}
          sizes="(max-width: 767px) 50vw, 220px"
          radius="none"
        />
        <VStack gap={1} padding={3} hAlign="stretch">
          <HStack gap={1.5} vAlign="start">
            <VegMark type={dish.veg_type} />
            <Text weight="bold" maxLines={2}>
              {dish.name}
            </Text>
          </HStack>
          <Text type="supporting" color="secondary" maxLines={1}>
            {dish.restaurant}
          </Text>
          <HStack gap={2} vAlign="center" hAlign="between">
            <Text type="supporting" color="secondary" hasTabularNumbers>
              {dish.eta_minutes} min
            </Text>
            <SpiceMeter level={dish.spice_level} />
          </HStack>
          <HStack gap={2} vAlign="center" hAlign="between">
            <Text weight="bold" size="lg" hasTabularNumbers>
              ₹{dish.price}
            </Text>
            <AddButton dish={dish} isDisabled={isDisabled} onSend={onSend} />
          </HStack>
        </VStack>
      </VStack>
    </Card>
  );
}

/** Search results: photo cards (or a compact list), and under the newest reply, quick replies that send messages. */
export function DishCards({
  dishes,
  isDisabled,
  hasReplies,
  onSend,
}: {
  dishes: DishCardData[];
  isDisabled: boolean;
  /** Quick replies only under Genie's newest reply. */
  hasReplies: boolean;
  onSend: (text: string) => void;
}) {
  const [isAll, setIsAll] = useState(false);
  const [view, setView] = useState("cards");
  const shown = isAll ? dishes : dishes.slice(0, FIRST);
  const isOneRestaurant = new Set(shown.map((d) => d.restaurant)).size === 1;
  const first = dishes[0];
  return (
    <VStack gap={2} hAlign="stretch" aria-label="Dishes Genie found">
      <HStack gap={2} vAlign="center" hAlign="between">
        <Text type="supporting" color="secondary">
          {dishes.length} {dishes.length === 1 ? "dish" : "dishes"} that fit your profile
        </Text>
        <SegmentedControl label="Show dishes as" size="sm" value={view} onChange={setView}>
          <SegmentedControlItem value="cards" label="Cards" />
          <SegmentedControlItem value="list" label="List" />
        </SegmentedControl>
      </HStack>
      {view === "cards" ? (
        <Grid columns={{ minWidth: 170, repeat: "fill" }} gap={3}>
          {shown.map((d) => (
            <PhotoCard key={d.dish_id} dish={d} isDisabled={isDisabled} onSend={onSend} />
          ))}
        </Grid>
      ) : (
        <Card padding={2} width="100%">
          <List density="compact" edge="flush" aria-label="Dish list">
            {shown.map((d) => (
              <ListItem
                key={d.dish_id}
                startContent={
                  <StackItem style={{ width: "3rem", flexShrink: 0 }}>
                    <FoodPhoto src={dishPhoto(d.name)} alt="" ratio={1} sizes="48px" />
                  </StackItem>
                }
                label={d.name}
                description={`${d.restaurant} · ${d.eta_minutes} min`}
                endContent={
                  <HStack gap={2} vAlign="center">
                    <VegMark type={d.veg_type} />
                    <Text weight="bold" hasTabularNumbers>
                      ₹{d.price}
                    </Text>
                    <AddButton dish={d} isDisabled={isDisabled} onSend={onSend} />
                  </HStack>
                }
              />
            ))}
          </List>
        </Card>
      )}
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
      {hasReplies && first && (
        <HStack gap={2} wrap="wrap" aria-label="Suggested replies">
          {isOneRestaurant && shown.length > 1 && (
            <Token label="Add all" size="lg" isDisabled={isDisabled} onClick={() => onSend(addAllMessage(shown))} />
          )}
          <Token label={`Just the ${first.name}`} size="lg" isDisabled={isDisabled} onClick={() => onSend(addMessage(first))} />
          <Token label="Show more options" size="lg" isDisabled={isDisabled} onClick={() => onSend(MORE_OPTIONS)} />
        </HStack>
      )}
    </VStack>
  );
}
