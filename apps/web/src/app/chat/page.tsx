import { Badge } from "@astryxdesign/core/Badge";
import { Card } from "@astryxdesign/core/Card";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { HStack, StackItem, VStack } from "@astryxdesign/core/Layout";
import { Heading, Text } from "@astryxdesign/core/Text";
import { SiteHeader } from "@/components/SiteHeader";
import { DIET_LABELS, allergenLabel } from "@/lib/profile";
import { requireSession } from "@/lib/server/session";
import { ChatComposer } from "./ChatComposer";

export const metadata = { title: "Chat · Genie" };

const page = { width: "100%", maxWidth: 1200, marginInline: "auto" } as const;

/** M8: layout only. M9 adds the agent, streaming replies, tool-call cards and the live cart. */
export default async function ChatPage() {
  const { profile } = await requireSession();
  const allergies = profile.allergens.length
    ? profile.allergens.map(allergenLabel).join(", ")
    : "none";
  return (
    <VStack gap={0}>
      <SiteHeader isSignedIn maxWidth={1200} />
      <HStack
        as="main"
        gap={6}
        padding={6}
        wrap="wrap"
        vAlign="start"
        style={page}
      >
        <StackItem size="fill" style={{ flex: "2 1 480px", minWidth: 0 }}>
          <VStack
            as="section"
            gap={4}
            hAlign="stretch"
            aria-label="Chat with Genie"
          >
            <Heading level={1}>Chat with Genie</Heading>
            <Card padding={6} width="100%">
              <VStack gap={6} hAlign="stretch">
                <EmptyState
                  headingLevel={2}
                  title="Tell Genie what you feel like eating"
                  description={`Ordering for ${profile.city}: ${DIET_LABELS[profile.diet]}, allergies ${allergies}, budget ₹${profile.budget}.`}
                />
                <ChatComposer />
              </VStack>
            </Card>
          </VStack>
        </StackItem>
        <StackItem style={{ flex: "1 1 300px", minWidth: 0 }}>
          <VStack as="aside" gap={4} hAlign="stretch" aria-label="Your cart">
            <HStack gap={2} vAlign="center">
              <Heading level={2}>Your cart</Heading>
              <Badge label="0" />
            </HStack>
            <Card padding={6} width="100%">
              <VStack gap={2}>
                <Text color="secondary">Your cart is empty.</Text>
                <Text type="supporting">
                  Items Genie adds show up here, with the total.
                </Text>
              </VStack>
            </Card>
          </VStack>
        </StackItem>
      </HStack>
    </VStack>
  );
}
