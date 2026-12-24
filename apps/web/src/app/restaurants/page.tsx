import { Banner } from "@astryxdesign/core/Banner";
import { VStack } from "@astryxdesign/core/Layout";
import { Heading, Text } from "@astryxdesign/core/Text";
import { AppFrame } from "@/components/AppFrame";
import { loadPublicRestaurants } from "@/lib/server/public-catalog";
import { requireSession } from "@/lib/server/session";
import { RestaurantBrowser } from "./RestaurantBrowser";

export const metadata = { title: "Restaurants · Twiggy Genie" };

/** Every restaurant in the user's city (real data from the API), with cuisine chips and search. */
export default async function RestaurantsPage({ searchParams }: { searchParams: Promise<{ cuisine?: string }> }) {
  const [{ name, profile }, { cuisine }] = await Promise.all([requireSession(), searchParams]);
  const restaurants = await loadPublicRestaurants(profile.city);
  return (
    <AppFrame section="restaurants" name={name} profile={profile}>
      <VStack as="section" gap={5} hAlign="stretch" className="twiggy-page" aria-label="Restaurants">
        <VStack gap={1}>
          <Heading level={1}>Restaurants in {profile.city}</Heading>
          <Text color="secondary">
            Ratings come from our data. Open a restaurant to see dishes that fit your diet and allergies.
          </Text>
        </VStack>
        {restaurants ? (
          <RestaurantBrowser restaurants={restaurants} initialCuisine={cuisine ?? null} />
        ) : (
          <Banner status="error" title="Could not load restaurants. Refresh the page in a moment." />
        )}
      </VStack>
    </AppFrame>
  );
}
