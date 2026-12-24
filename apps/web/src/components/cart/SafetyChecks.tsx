"use client";

import { Card } from "@astryxdesign/core/Card";
import { Icon } from "@astryxdesign/core/Icon";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Heading, Text } from "@astryxdesign/core/Text";
import type { Diet, MenuOutput } from "@twiggy/shared";
import { useEffect, useState } from "react";
import { ShieldIcon } from "@/components/icons";
import { useCart } from "@/lib/cart-store";
import { type SafetyCheck, safetyChecks } from "@/lib/safety";

export interface SafetyProfile {
  diet: Diet;
  allergens: readonly string[];
  budget: number;
}

function CheckRow({ check }: { check: SafetyCheck }) {
  return (
    <HStack gap={2} vAlign="start" data-state={check.state}>
      {check.state === "pending" ? (
        <Icon icon="clock" color="secondary" size="sm" label="Checking" />
      ) : (
        <Icon
          icon={check.state === "ok" ? "success" : "error"}
          color={check.state === "ok" ? "success" : "error"}
          size="sm"
          label={check.state === "ok" ? "Passes" : "Fails"}
        />
      )}
      <VStack gap={0}>
        <Text weight="semibold">{check.label}</Text>
        {check.reason && (
          <Text type="supporting" style={{ color: "var(--color-text-error)" }}>
            {check.reason}
          </Text>
        )}
      </VStack>
    </HStack>
  );
}

/**
 * The current cart against the profile: ✓ diet, ✓ each allergy, ✓ budget (red ✗ with the reason when one fails).
 * Each dish's veg type and allergens come from the restaurant's menu (GET /api/menu/:id).
 */
export function SafetyChecks({ profile }: { profile: SafetyProfile }) {
  const { cart } = useCart();
  const restaurantId = cart?.restaurant?.restaurant_id;
  const [menu, setMenu] = useState<{ id: string; data: MenuOutput } | null>(null);

  useEffect(() => {
    if (!restaurantId || menu?.id === restaurantId) return;
    let isCurrent = true;
    fetch(`/api/menu/${restaurantId}`)
      .then((res) => (res.ok ? (res.json() as Promise<MenuOutput>) : null))
      .then((data) => isCurrent && data && setMenu({ id: restaurantId, data }))
      .catch(() => undefined);
    return () => {
      isCurrent = false;
    };
  }, [restaurantId, menu?.id]);

  const checks =
    cart && cart.items.length > 0
      ? safetyChecks(cart, menu && menu.id === restaurantId ? menu.data : null, profile)
      : null;
  const hasFail = checks?.some((c) => c.state === "fail") ?? false;
  return (
    <Card padding={4} width="100%" aria-label="Safety checks">
      <VStack gap={3} hAlign="stretch">
        <HStack gap={2} vAlign="center">
          <Icon icon={ShieldIcon} color={hasFail ? "error" : "success"} size="md" />
          <Heading level={3}>Safety checks</Heading>
        </HStack>
        {checks ? (
          <VStack gap={2} as="ul" aria-label="Checks for this cart">
            {checks.map((c) => (
              <VStack key={c.id} as="li">
                <CheckRow check={c} />
              </VStack>
            ))}
          </VStack>
        ) : (
          <Text type="supporting" color="secondary">
            Add a dish and Genie checks it against your diet, allergies and budget here. The server checks every dish
            too.
          </Text>
        )}
      </VStack>
    </Card>
  );
}
