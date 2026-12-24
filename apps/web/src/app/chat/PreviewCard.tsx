"use client";

import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Divider } from "@astryxdesign/core/Divider";
import { Icon } from "@astryxdesign/core/Icon";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { List, ListItem } from "@astryxdesign/core/List";
import { Heading, Text } from "@astryxdesign/core/Text";
import { Token } from "@astryxdesign/core/Token";
import type { PreviewOutput } from "@twiggy/shared";
import { NOT_NOW, YES_PLACE_IT } from "@/lib/chat-types";

/** The order summary Genie asks about. The buttons send the same words the user could type. */
export function PreviewCard({
  preview,
  budget,
  isActive,
  onAnswer,
}: {
  preview: PreviewOutput;
  budget: number;
  /** Only the latest preview, while Genie is idle, can be answered. */
  isActive: boolean;
  onAnswer: (text: string) => void;
}) {
  const isHighValue = preview.reconfirmation_reasons.includes("HIGH_VALUE");
  return (
    <Card padding={4} width="100%" maxWidth="34rem" aria-label="Order preview">
      <VStack gap={3} hAlign="stretch">
        <VStack gap={0.5}>
          <Heading level={3}>Your order</Heading>
          <Text type="supporting" color="secondary">
            From {preview.restaurant.name}
          </Text>
        </VStack>
        <List density="compact" edge="flush" aria-label="Order items">
          {preview.items.map((item) => (
            <ListItem
              key={item.dish_id}
              label={`${item.qty} × ${item.name}`}
              endContent={<Text hasTabularNumbers>₹{item.line_total}</Text>}
            />
          ))}
        </List>
        <Divider />
        <HStack hAlign="between" vAlign="center">
          <Text weight="bold" size="lg">
            Total
          </Text>
          <Text weight="bold" size="lg" hasTabularNumbers>
            ₹{preview.total}
          </Text>
        </HStack>
        <VStack gap={1}>
          <HStack gap={2} vAlign="center">
            <Icon icon="clock" size="sm" color="secondary" />
            <Text color="secondary">Arrives in about {preview.eta_minutes} min</Text>
          </HStack>
          <Text type="supporting" color="secondary">
            To {preview.delivery_address.address_text}
          </Text>
        </VStack>
        {(preview.over_budget || isHighValue) && (
          <HStack gap={2} wrap="wrap">
            {preview.over_budget && (
              <Token color="orange" icon={<Icon icon="warning" size="xsm" />} label={`Over your ₹${budget} budget`} />
            )}
            {isHighValue && <Token color="orange" icon={<Icon icon="warning" size="xsm" />} label="Above ₹2000" />}
          </HStack>
        )}
        {isActive && (
          <HStack gap={2} wrap="wrap">
            <Button label={YES_PLACE_IT} variant="primary" size="lg" onClick={() => onAnswer(YES_PLACE_IT)} />
            <Button label={NOT_NOW} variant="secondary" size="lg" onClick={() => onAnswer(NOT_NOW)} />
          </HStack>
        )}
      </VStack>
    </Card>
  );
}
