"use client";

import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { VStack } from "@astryxdesign/core/Layout";
import { useSessionAction } from "./useSessionAction";

/** "Try the demo": a fresh guest account with the demo profile (veg, peanut allergy, Bengaluru, ₹500). */
export function DemoButton({
  size = "lg",
  variant = "primary",
}: {
  size?: "md" | "lg";
  variant?: "primary" | "secondary" | "ghost";
}) {
  const { run, error, isLoading } = useSessionAction(
    "/api/session/demo",
    "/chat",
  );
  return (
    <VStack gap={2} hAlign="start">
      <Button
        label="Try the demo"
        variant={variant}
        size={size}
        isLoading={isLoading}
        onClick={() => void run()}
      />
      {error && <Banner status="error" title={error} />}
    </VStack>
  );
}
