import { Card } from "@astryxdesign/core/Card";
import { Center } from "@astryxdesign/core/Center";
import { VStack } from "@astryxdesign/core/Layout";
import { Heading, Text } from "@astryxdesign/core/Text";
import { SiteHeader } from "@/components/SiteHeader";
import { requireSession } from "@/lib/server/session";
import { ProfileForm } from "./ProfileForm";

export const metadata = { title: "Profile · Genie" };

export default async function ProfilePage() {
  const { profile } = await requireSession();
  return (
    <VStack gap={0}>
      <SiteHeader isSignedIn maxWidth={1080} />
      <Center role="main" axis="horizontal" padding={6}>
        <VStack
          gap={4}
          hAlign="stretch"
          style={{ width: "100%", maxWidth: 560 }}
        >
          <VStack gap={1}>
            <Heading level={1}>Your profile</Heading>
            <Text color="secondary">
              The server checks every dish against this, for Genie and any other
              assistant.
            </Text>
          </VStack>
          <Card padding={6} width="100%">
            <ProfileForm initial={profile} />
          </Card>
        </VStack>
      </Center>
    </VStack>
  );
}
