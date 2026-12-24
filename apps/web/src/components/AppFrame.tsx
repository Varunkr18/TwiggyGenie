"use client";

import { AppShell } from "@astryxdesign/core/AppShell";
import { Avatar } from "@astryxdesign/core/Avatar";
import { Badge } from "@astryxdesign/core/Badge";
import { BottomSheet } from "@astryxdesign/core/BottomSheet";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Drawer, DrawerHeader } from "@astryxdesign/core/Drawer";
import { useMediaQuery } from "@astryxdesign/core/hooks";
import { Icon } from "@astryxdesign/core/Icon";
import { HStack, StackItem, VStack } from "@astryxdesign/core/Layout";
import { SideNav, SideNavItem, SideNavSection } from "@astryxdesign/core/SideNav";
import { Heading, Text } from "@astryxdesign/core/Text";
import { Token } from "@astryxdesign/core/Token";
import { TopNav, TopNavHeading } from "@astryxdesign/core/TopNav";
import type { ReactNode } from "react";
import { CartContents } from "@/components/cart/CartContents";
import { CartIcon, ChatIcon, PencilIcon, PinIcon, ReceiptIcon, StoreIcon, UserIcon } from "@/components/icons";
import { LogoutForm } from "@/components/LogoutForm";
import { LogoMark } from "@/components/Mascot";
import { CartProvider, useCart } from "@/lib/cart-store";
import { type Profile, DIET_LABELS, allergenLabel } from "@/lib/profile";
import { OrderTracker } from "@/app/chat/OrderTracker";
import { shortOrderId } from "@/app/chat/tool-parts";

export type FrameSection = "chat" | "restaurants" | "orders" | "profile";

const NAV: { id: FrameSection; label: string; short: string; href: string; icon: typeof ChatIcon }[] = [
  { id: "chat", label: "Genie Chat", short: "Chat", href: "/chat", icon: ChatIcon },
  { id: "restaurants", label: "Restaurants", short: "Restaurants", href: "/restaurants", icon: StoreIcon },
  { id: "orders", label: "My Orders", short: "Orders", href: "/orders", icon: ReceiptIcon },
];

const cartLabel = (count: number, total: number) =>
  count ? `View cart, ${count} ${count === 1 ? "item" : "items"}, ₹${total}` : "View cart, empty";

/** Diet, allergies and budget at a glance, with a link to change them. */
function PreferencesCard({ profile }: { profile: Profile }) {
  return (
    <Card padding={3} width="100%" variant="muted" aria-label="Your preferences">
      <VStack gap={2}>
        <Text type="supporting" weight="semibold">
          Your preferences
        </Text>
        <HStack gap={1} wrap="wrap">
          <Token
            size="sm"
            color={profile.diet === "nonveg" ? "default" : "green"}
            label={DIET_LABELS[profile.diet]}
          />
          {profile.allergens.map((a) => (
            <Token key={a} size="sm" color="red" label={`No ${allergenLabel(a).toLowerCase()}`} />
          ))}
          <Token size="sm" label={`Budget ₹${profile.budget}`} />
        </HStack>
        <Button
          href="/profile"
          label="Edit preferences"
          variant="ghost"
          size="sm"
          icon={<Icon icon={PencilIcon} size="xsm" />}
        >
          Edit
        </Button>
      </VStack>
    </Card>
  );
}

/** The cart from anywhere: a bottom sheet on phones, a side drawer on wider screens. */
function CartSheet() {
  const { isSheetOpen, setIsSheetOpen, activeOrder } = useCart();
  const isPhone = useMediaQuery("(max-width: 767px)");
  const body = (
    <VStack gap={3} hAlign="stretch">
      {activeOrder && (
        <VStack gap={2} hAlign="stretch" aria-label="Your active order">
          <Text weight="semibold">
            Order {shortOrderId(activeOrder.order_id)} · {activeOrder.restaurant.name}
          </Text>
          <OrderTracker orderId={activeOrder.order_id} isCompact />
        </VStack>
      )}
      <CartContents />
    </VStack>
  );
  if (isPhone)
    return (
      <BottomSheet label="Your cart" isOpen={isSheetOpen} onOpenChange={setIsSheetOpen} padding={4} height="hug">
        <VStack gap={3} hAlign="stretch">
          <Heading level={2}>Your cart</Heading>
          {body}
        </VStack>
      </BottomSheet>
    );
  return (
    <Drawer label="Your cart" isOpen={isSheetOpen} onOpenChange={setIsSheetOpen} width={420}>
      <DrawerHeader title="Your cart" onOpenChange={setIsSheetOpen} />
      {body}
    </Drawer>
  );
}

/** A bottom-nav item: the icon over a short label. */
function NavLabel({ icon, text, isActive }: { icon: typeof ChatIcon; text: string; isActive: boolean }) {
  return (
    <VStack gap={0.5} hAlign="center">
      <Icon icon={icon} size="sm" color={isActive ? "accent" : "secondary"} />
      <Text size="xsm" weight={isActive ? "bold" : "normal"}>
        {text}
      </Text>
    </VStack>
  );
}

/** Phones: the main destinations as a bar at the bottom of the screen. */
function BottomNav({ section }: { section: FrameSection | null }) {
  const { count, cart, setIsSheetOpen } = useCart();
  return (
    <HStack as="nav" aria-label="Bottom navigation" className="twiggy-bottom-nav" hAlign="between" vAlign="center">
      {NAV.map((n) => (
        <StackItem key={n.id} size="fill">
          <Button
            href={n.href}
            label={n.label}
            variant={section === n.id ? "secondary" : "ghost"}
            size="lg"
            width="100%"
            aria-current={section === n.id ? "page" : undefined}
          >
            <NavLabel icon={n.icon} text={n.short} isActive={section === n.id} />
          </Button>
        </StackItem>
      ))}
      <StackItem size="fill">
        <Button
          label={cartLabel(count, cart?.total ?? 0)}
          variant="ghost"
          size="lg"
          width="100%"
          onClick={() => setIsSheetOpen(true)}
        >
          <NavLabel icon={CartIcon} text={count ? `Cart · ${count}` : "Cart"} isActive={false} />
        </Button>
      </StackItem>
    </HStack>
  );
}

function Frame({
  section,
  name,
  profile,
  children,
}: {
  section: FrameSection | null;
  name: string | null;
  profile: Profile;
  children: ReactNode;
}) {
  const { count, cart, setIsSheetOpen } = useCart();
  const who = name ?? "Guest";
  return (
    <>
      <AppShell
        height="fill"
        variant="wash"
        contentPadding={0}
        topNav={
          <TopNav
            label="Main"
            heading={
              <TopNavHeading
                logo={<LogoMark size={34} />}
                heading="Twiggy Genie"
                headingHref="/"
              />
            }
            endContent={
              <HStack gap={2} vAlign="center">
                <Token
                  label={profile.city}
                  description="Your delivery city (from your profile)"
                  icon={<Icon icon={PinIcon} size="xsm" color="accent" />}
                  href="/profile"
                />
                <Avatar name={who} size="sm" href="/profile" alt={`${who}, profile`} />
                <HStack className="twiggy-desktop-only">
                  <LogoutForm />
                </HStack>
              </HStack>
            }
          />
        }
        sideNav={
          <SideNav
            footer={
              <VStack gap={2} hAlign="stretch">
                <PreferencesCard profile={profile} />
                <VStack hAlign="stretch" className="twiggy-phone-only">
                  <LogoutForm />
                </VStack>
              </VStack>
            }
          >
            <SideNavSection title="Menu" isHeaderHidden>
              {NAV.map((n) => (
                <SideNavItem
                  key={n.id}
                  label={n.label}
                  href={n.href}
                  icon={n.icon}
                  isSelected={section === n.id}
                  size="lg"
                />
              ))}
              <SideNavItem
                label="Cart"
                icon={CartIcon}
                size="lg"
                onClick={() => setIsSheetOpen(true)}
                endContent={count ? <Badge variant="orange" label={String(count)} aria-label={cartLabel(count, cart?.total ?? 0)} /> : undefined}
              />
              <SideNavItem label="Profile" href="/profile" icon={UserIcon} isSelected={section === "profile"} size="lg" />
            </SideNavSection>
          </SideNav>
        }
      >
        {children}
      </AppShell>
      <BottomNav section={section} />
      <CartSheet />
    </>
  );
}

/** The signed-in app frame: top bar, sidebar with preferences, phone bottom nav and the cart sheet. */
export function AppFrame(props: {
  section: FrameSection | null;
  name: string | null;
  profile: Profile;
  children: ReactNode;
}) {
  return (
    <CartProvider>
      <Frame {...props} />
    </CartProvider>
  );
}
