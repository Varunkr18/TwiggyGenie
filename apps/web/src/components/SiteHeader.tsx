import { Button } from "@astryxdesign/core/Button";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Link } from "@astryxdesign/core/Link";
import { TopNav } from "@astryxdesign/core/TopNav";

/** The top bar. Signed in: Chat, Profile and a Log out form (POST, so a link cannot log you out). */
export function SiteHeader({
  isSignedIn,
  maxWidth = 1080,
}: {
  isSignedIn: boolean;
  /** Matches the page container below, so the wordmark lines up with the content. */
  maxWidth?: number;
}) {
  return (
    <VStack
      as="header"
      style={{
        width: "100%",
        maxWidth,
        marginInline: "auto",
        paddingInline: "var(--spacing-4)",
      }}
    >
      <TopNav
        label="Main"
        heading={
          <Link href="/" color="primary" weight="bold">
            Twiggy Genie
          </Link>
        }
        endContent={
          isSignedIn ? (
            <HStack gap={2} vAlign="center">
              <Button href="/chat" label="Chat" variant="ghost" size="sm" />
              <Button
                href="/profile"
                label="Profile"
                variant="ghost"
                size="sm"
              />
              <form action="/api/session/logout" method="post">
                <Button
                  type="submit"
                  label="Log out"
                  variant="secondary"
                  size="sm"
                />
              </form>
            </HStack>
          ) : (
            <HStack gap={2} vAlign="center">
              <Button href="/login" label="Log in" variant="ghost" size="sm" />
              <Button
                href="/signup"
                label="Sign up"
                variant="secondary"
                size="sm"
              />
            </HStack>
          )
        }
      />
    </VStack>
  );
}
