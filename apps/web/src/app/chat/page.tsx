import { VStack } from "@astryxdesign/core/Layout";
import { SiteHeader } from "@/components/SiteHeader";
import { DIET_LABELS, allergenLabel } from "@/lib/profile";
import { requireSession } from "@/lib/server/session";
import { GenieChat } from "./GenieChat";

export const metadata = { title: "Chat · Genie" };

/** Chat with Genie (streaming replies, step trace, dish cards, order preview) next to the live cart. */
export default async function ChatPage() {
  const { profile } = await requireSession();
  return (
    <VStack gap={0}>
      <SiteHeader isSignedIn maxWidth={1200} />
      <GenieChat
        profile={{
          city: profile.city,
          diet: DIET_LABELS[profile.diet],
          allergies: profile.allergens.map(allergenLabel),
          budget: profile.budget,
        }}
      />
    </VStack>
  );
}
