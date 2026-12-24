import { createHash } from "node:crypto";
import { AppFrame } from "@/components/AppFrame";
import { HISTORY_PREFIX } from "@/lib/chat-types";
import { loadUsual, requireSession, sessionToken } from "@/lib/server/session";
import { GenieChatWithHistory } from "./GenieChat";

export const metadata = { title: "Chat · Twiggy Genie" };

/** Chat with Genie (streaming replies, dish cards, order preview, MCP tools footer) beside the cart rail. */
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
    <AppFrame section="chat" name={name} profile={profile}>
      <GenieChatWithHistory
        storageKey={storageKey}
        name={name}
        usual={usual && { dish: usual.dish.name, restaurant: usual.restaurant.name }}
        profile={{
          city: profile.city,
          diet: profile.diet,
          allergens: profile.allergens,
          budget: profile.budget,
        }}
      />
    </AppFrame>
  );
}
