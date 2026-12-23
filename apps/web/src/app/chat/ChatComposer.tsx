"use client";

import { Button } from "@astryxdesign/core/Button";
import { HStack, StackItem } from "@astryxdesign/core/Layout";
import { TextInput } from "@astryxdesign/core/TextInput";

/** Disabled until M9 wires the agent. */
export function ChatComposer() {
  return (
    <HStack gap={2} vAlign="end">
      <StackItem size="fill">
        <TextInput
          label="Message"
          value=""
          placeholder="Something spicy under ₹300…"
          description="Chat opens in the next update."
          isDisabled
          width="100%"
        />
      </StackItem>
      <Button label="Send" variant="primary" isDisabled />
    </HStack>
  );
}
