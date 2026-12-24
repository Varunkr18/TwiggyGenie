import { createHash } from "node:crypto";
import { VStack } from "@astryxdesign/core/Layout";
import { SiteHeader } from "@/components/SiteHeader";
import { HISTORY_PREFIX } from "@/lib/chat-types";
import { DIET_LABELS, allergenLabel } from "@/lib/profile";
import { loadUsual, requireSession, sessionToken } from "@/lib/server/session";
import { GenieChatWithHistory } from "./GenieChat";

export const metadata = { title: "Chat · Genie" };

/** Chat with Genie (streaming replies, step trace, dish cards, order preview) next to the live cart. */
export default async function ChatPage() {
  // The usual needs only the token, so it loads in parallel with the session check.
  const cookieToken = await sessionToken();
  const [{ token, name, profile }, usual] = await Promise.all([
    requireSession(),
    cookieToken ? loadUsual(cookieToken) : null,
  ]);
  // A hash of the session, never the token itself: another login in this tab gets a fresh history.
  const storageKey = HISTORY_PREFIX + createHash("sha256").update(token).digest("hex").slice(0, 16);
  return (
    <VStack gap={0}>
      <SiteHeader isSignedIn maxWidth={1200} />
      <GenieChatWithHistory
        storageKey={storageKey}
        name={name}
        usual={usual && { dish: usual.dish.name, restaurant: usual.restaurant.name }}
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
