import { Card } from "@astryxdesign/core/Card";
import { Center } from "@astryxdesign/core/Center";
import { VStack } from "@astryxdesign/core/Layout";
import { Heading, Text } from "@astryxdesign/core/Text";
import type { ReactNode } from "react";
import { SiteHeader } from "./SiteHeader";

/** The login/signup frame from the Astryx `login` template: one centred card on the body background. */
export function AuthFrame({
  title,
  subtitle,
  maxWidth = 440,
  children,
}: {
  title: string;
  subtitle: string;
  maxWidth?: number;
  children: ReactNode;
}) {
  return (
    <VStack gap={0}>
      <SiteHeader isSignedIn={false} />
      <Center role="main" axis="horizontal" padding={6}>
        <VStack gap={4} hAlign="stretch" style={{ width: "100%", maxWidth }}>
          <Card padding={8} width="100%">
            <VStack gap={4} hAlign="stretch">
              <VStack gap={1} hAlign="center">
                <Heading level={1}>{title}</Heading>
                <Text color="secondary" size="sm">
                  {subtitle}
                </Text>
              </VStack>
              {children}
            </VStack>
          </Card>
        </VStack>
      </Center>
    </VStack>
  );
}
