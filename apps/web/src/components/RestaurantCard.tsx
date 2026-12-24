import { ClickableCard } from "@astryxdesign/core/ClickableCard";
import { Icon } from "@astryxdesign/core/Icon";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Text } from "@astryxdesign/core/Text";
import { Token } from "@astryxdesign/core/Token";
import { FoodPhoto } from "@/components/FoodPhoto";
import { AppIcon } from "@/components/AppIcon";
import { cuisinePhoto } from "@/lib/food-images";

/** The public restaurant facts (GET /api/public/restaurants): no description, no user data. */
export interface PublicRestaurant {
  restaurant_id: string;
  name: string;
  cuisine: string;
  rating: number;
  price_band: number;
  is_open: boolean;
  open_now: boolean;
  open_hours: string;
  night_only: boolean;
  eta_minutes: number;
  avg_dish_price: number;
  dish_count: number;
  veg_dish_count: number;
}

/** One restaurant: cuisine photo, name, the dataset rating (no review counts), cuisine, ETA and average dish price. */
export function RestaurantCard({ r, isPriority = false }: { r: PublicRestaurant; isPriority?: boolean }) {
  return (
    <ClickableCard
      href={`/restaurants/${r.restaurant_id}`}
      label={`${r.name}, ${r.cuisine}, rated ${r.rating}`}
      padding={0}
      width="100%"
    >
      <VStack gap={0} hAlign="stretch">
        <FoodPhoto
          src={cuisinePhoto(r.cuisine)}
          alt=""
          ratio={16 / 10}
          sizes="(max-width: 767px) 100vw, (max-width: 1279px) 33vw, 300px"
          radius="none"
          isPriority={isPriority}
        />
        <VStack gap={1.5} padding={3} hAlign="stretch">
          <HStack gap={2} hAlign="between" vAlign="start">
            <Text weight="bold" maxLines={1}>
              {r.name}
            </Text>
            <HStack gap={0.5} vAlign="center" aria-label={`Rating ${r.rating} out of 5`} role="img">
              <AppIcon name="star" size="sm" color="orange" />
              <Text weight="semibold" hasTabularNumbers>
                {r.rating.toFixed(1)}
              </Text>
            </HStack>
          </HStack>
          <Text type="supporting" color="secondary">
            {r.cuisine}
          </Text>
          <HStack gap={3} vAlign="center" wrap="wrap">
            <HStack gap={1} vAlign="center">
              <Icon icon="clock" size="xsm" color="secondary" />
              <Text type="supporting" color="secondary" hasTabularNumbers>
                {r.eta_minutes} min
              </Text>
            </HStack>
            <Text type="supporting" color="secondary" hasTabularNumbers>
              ~₹{r.avg_dish_price} a dish
            </Text>
          </HStack>
          {(!r.is_open || r.night_only) && (
            <HStack gap={1.5} wrap="wrap">
              {!r.is_open && <Token size="sm" color="red" label="Closed" />}
              {r.night_only && (
                <Token size="sm" color="purple" icon={<AppIcon name="moon" size="xsm" />} label={`Night only · ${r.open_hours}`} />
              )}
            </HStack>
          )}
        </VStack>
      </VStack>
    </ClickableCard>
  );
}
