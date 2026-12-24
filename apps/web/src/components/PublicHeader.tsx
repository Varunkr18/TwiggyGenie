import { Button } from "@astryxdesign/core/Button";
import { HStack } from "@astryxdesign/core/Layout";
import { TopNav, TopNavHeading, TopNavItem } from "@astryxdesign/core/TopNav";
import { LogoMark } from "./Mascot";
import { LogoutForm } from "./LogoutForm";

/** The landing page's top bar: logo, the main pages, and log in / sign up (or chat / log out when signed in). */
export function PublicHeader({ isSignedIn }: { isSignedIn: boolean }) {
  return (
    <TopNav
      label="Main"
      heading={<TopNavHeading logo={<LogoMark size={34} />} heading="Twiggy Genie" headingHref="/" />}
      startContent={
        <>
          <TopNavItem label="Home" href="/" isSelected />
          <TopNavItem label="Restaurants" href="/restaurants" />
          <TopNavItem label="Genie" href="/chat" />
          <TopNavItem label="Orders" href="/orders" />
        </>
      }
      endContent={
        isSignedIn ? (
          <HStack gap={2} vAlign="center">
            <Button href="/chat" label="Open chat" variant="primary" size="sm" />
            <LogoutForm />
          </HStack>
        ) : (
          <HStack gap={2} vAlign="center">
            <Button href="/login" label="Log in" variant="ghost" size="sm" />
            <Button href="/signup" label="Sign up" variant="secondary" size="sm" />
          </HStack>
        )
      }
    />
  );
}
