import { Card } from "@astryxdesign/core/Card";
import { VStack } from "@astryxdesign/core/Layout";
import { Heading, Text } from "@astryxdesign/core/Text";
import { AppFrame } from "@/components/AppFrame";
import { requireSession } from "@/lib/server/session";
import { ProfileForm } from "./ProfileForm";

export const metadata = { title: "Profile · Twiggy Genie" };

export default async function ProfilePage() {
  const { name, profile } = await requireSession();
  return (
    <AppFrame section="profile" name={name} profile={profile}>
      <VStack as="section" gap={4} hAlign="stretch" className="twiggy-page" aria-label="Your profile">
        <VStack gap={4} hAlign="stretch" style={{ width: "100%", maxWidth: "40rem" }}>
          <VStack gap={1}>
            <Heading level={1}>Your profile</Heading>
            <Text color="secondary">
              The server checks every dish against this, for Genie and any other assistant.
            </Text>
          </VStack>
          <Card padding={6} width="100%">
            <ProfileForm initial={profile} />
          </Card>
        </VStack>
      </VStack>
    </AppFrame>
  );
}
