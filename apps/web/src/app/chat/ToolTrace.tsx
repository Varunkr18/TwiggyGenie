"use client";

import { Collapsible } from "@astryxdesign/core/Collapsible";
import { Icon } from "@astryxdesign/core/Icon";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Spinner } from "@astryxdesign/core/Spinner";
import { Text } from "@astryxdesign/core/Text";
import { useState } from "react";
import type { ToolEnd } from "@/lib/chat-types";
import { cardStatus, formatMs, resultSummary, stepLabel, toolName, type ToolPart, toolResult } from "./tool-parts";

const STATUS_ICON = { complete: "success", error: "warning" } as const;
const STATUS_COLOR = { complete: "success", error: "warning" } as const;

function StepStatus({ part }: { part: ToolPart }) {
  const status = cardStatus(part);
  if (status === "pending" || status === "running") return <Spinner size="sm" label="Working" />;
  return <Icon icon={STATUS_ICON[status]} color={STATUS_COLOR[status]} size="sm" label={status === "complete" ? "Done" : "Needs attention"} />;
}

/** One step: icon and friendly label; the inputs, result code and time only when opened (or in debug mode). */
function Step({ part, end, isDebug }: { part: ToolPart; end?: ToolEnd; isDebug: boolean }) {
  const result = toolResult(part);
  const summary = resultSummary(part) ?? end?.summary;
  const orderId = result?.data && typeof result.data.order_id === "string" ? result.data.order_id : undefined;
  return (
    <Collapsible
      defaultIsOpen={isDebug}
      chevronPosition="end"
      trigger={
        <HStack gap={2} vAlign="center">
          <StepStatus part={part} />
          <Text size="sm">{stepLabel(part)}</Text>
        </HStack>
      }
    >
      <VStack gap={1} paddingInlineStart={6} paddingBlockEnd={1}>
        <Text type="supporting" color="secondary">
          Tool: {toolName(part)}
        </Text>
        <Text type="code" size="xsm" wordBreak="break-all">
          {JSON.stringify(part.input ?? {})}
        </Text>
        {result && (
          <Text type="supporting" color="secondary">
            Result: {result.code}
            {end ? `, ${formatMs(end.ms)}` : ""}
          </Text>
        )}
        {orderId && (
          <Text type="supporting" color="secondary" wordBreak="break-all">
            Order id: {orderId}
          </Text>
        )}
        {summary && <Text type="supporting">{summary}</Text>}
      </VStack>
    </Collapsible>
  );
}

/**
 * The readable trace of one reply (the brief asks for one): a footer line naming the MCP tools Genie called,
 * "MCP tools: search_restaurants · add_to_cart". It opens into one short line per step; each step opens into its
 * inputs, result code and time. Open from the start with ?debug=1.
 */
export function ToolTrace({
  parts,
  ends,
  isDebug,
}: {
  parts: ToolPart[];
  ends: Map<string, ToolEnd>;
  isDebug: boolean;
}) {
  const [isOpen, setIsOpen] = useState(isDebug);
  const names = [...new Set(parts.map(toolName))];
  return (
    <Collapsible
      isOpen={isOpen}
      onOpenChange={setIsOpen}
      chevronPosition="end"
      trigger={
        <HStack gap={2} vAlign="center">
          <Icon icon="wrench" size="sm" color="secondary" />
          <Text type="supporting" color="secondary">
            MCP tools: {names.join(" · ")}
          </Text>
        </HStack>
      }
    >
      <VStack gap={0.5} paddingInlineStart={2} hAlign="stretch" aria-label="Genie's steps">
        {parts.map((p) => (
          <Step key={p.toolCallId} part={p} end={ends.get(p.toolCallId)} isDebug={isDebug} />
        ))}
      </VStack>
    </Collapsible>
  );
}
