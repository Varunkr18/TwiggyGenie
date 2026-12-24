import { Banner } from "@astryxdesign/core/Banner";
import { Card } from "@astryxdesign/core/Card";
import { HStack, StackItem, VStack } from "@astryxdesign/core/Layout";
import { Link } from "@astryxdesign/core/Link";
import { Heading, Text } from "@astryxdesign/core/Text";
import { Token } from "@astryxdesign/core/Token";
import type { MenuOutput } from "@twiggy/shared";
import { notFound } from "next/navigation";
import { AppFrame } from "@/components/AppFrame";
import { AppIcon } from "@/components/AppIcon";
import { CartRail } from "@/components/cart/CartRail";
import { FoodPhoto } from "@/components/FoodPhoto";
import { cuisinePhoto } from "@/lib/food-images";
import { callApi } from "@/lib/server/api";
import { requireSession } from "@/lib/server/session";
import { MenuList } from "./MenuList";

export const metadata = { title: "Menu · Twiggy Genie" };

/**
 * One restaurant's menu (GET /api/restaurants/:id/menu with the user's session, so every dish carries the
 * server's allowed_for_you verdict). The restaurant description is untrusted dataset text and is never shown.
 */
export default async function MenuPage({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, { token, name, profile }] = await Promise.all([params, requireSession()]);
  if (!/^R\d{3}$/.test(id)) notFound();
  const res = await callApi<MenuOutput>(`/api/restaurants/${id}/menu`, { token });
  if (res.status === 404) notFound();
  const menu = res.ok ? res.body : null;
  const r = menu?.restaurant;
  const allowed = menu?.dishes.filter((d) => d.allowed_for_you).length ?? 0;

  return (
    <AppFrame section="restaurants" name={name} profile={profile}>
      <HStack gap={0} vAlign="stretch" className="genie-page">
        <VStack as="section" gap={4} hAlign="stretch" className="genie-chat-col twiggy-scroll-col" aria-label="Menu">
          <Link href="/restaurants">← All restaurants</Link>
          {!menu || !r ? (
            <Banner status="error" title="Could not load this menu. Refresh the page in a moment." />
          ) : (
            <>
              <Card padding={0} width="100%">
                <HStack gap={4} vAlign="center" wrap="wrap" padding={4}>
                  <StackItem style={{ width: "8rem", flexShrink: 0 }}>
                    <FoodPhoto src={cuisinePhoto(r.cuisine)} alt="" ratio={1} sizes="128px" isPriority />
                  </StackItem>
                  <VStack gap={1.5} style={{ flex: "1 1 14rem", minWidth: 0 }}>
                    <Heading level={1}>{r.name}</Heading>
                    <HStack gap={3} vAlign="center" wrap="wrap">
                      <HStack gap={0.5} vAlign="center" role="img" aria-label={`Rating ${r.rating} out of 5`}>
                        <AppIcon name="star" size="sm" color="orange" />
                        <Text weight="semibold" hasTabularNumbers>
                          {r.rating.toFixed(1)}
                        </Text>
                      </HStack>
                      <Text color="secondary">{r.cuisine}</Text>
                      <Text color="secondary">{r.city}</Text>
                      <Text color="secondary" hasTabularNumbers>
                        Hours {r.open_hours}
                      </Text>
                    </HStack>
                    <HStack gap={1.5} wrap="wrap">
                      {/* Only is_open=false stops orders; open_now (listed hours) is information. */}
                      {!r.is_open ? (
                        <Token size="sm" color="red" label="Closed" />
                      ) : r.open_now ? (
                        <Token size="sm" color="green" label="Open now" />
                      ) : (
                        <Token size="sm" color="gray" label="Outside listed hours · taking orders" />
                      )}
                      <Token size="sm" label={`${allowed} of ${menu.dishes.length} dishes fit your profile`} />
                    </HStack>
                  </VStack>
                </HStack>
              </Card>
              <MenuList menu={menu} allergens={profile.allergens} />
            </>
          )}
        </VStack>
        <CartRail profile={profile} />
      </HStack>
    </AppFrame>
  );
}
