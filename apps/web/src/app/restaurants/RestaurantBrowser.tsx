"use client";

import { Grid } from "@astryxdesign/core/Grid";
import { HStack, StackItem, VStack } from "@astryxdesign/core/Layout";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Token } from "@astryxdesign/core/Token";
import { useMemo, useState } from "react";
import { type PublicRestaurant, RestaurantCard } from "@/components/RestaurantCard";
import { CUISINES } from "@/lib/food-images";

const ALL = "All";

/** The city's restaurants with cuisine chips and a name search (both client-side over the real list). */
export function RestaurantBrowser({
  restaurants,
  initialCuisine,
}: {
  restaurants: PublicRestaurant[];
  initialCuisine: string | null;
}) {
  const [cuisine, setCuisine] = useState(
    initialCuisine && CUISINES.some((c) => c === initialCuisine) ? initialCuisine : ALL,
  );
  const [query, setQuery] = useState("");
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return restaurants.filter(
      (r) =>
        (cuisine === ALL || r.cuisine === cuisine) &&
        (!q || r.name.toLowerCase().includes(q) || r.cuisine.toLowerCase().includes(q)),
    );
  }, [restaurants, cuisine, query]);

  return (
    <VStack gap={4} hAlign="stretch">
      <HStack gap={3} vAlign="center" wrap="wrap">
        <StackItem style={{ flex: "1 1 16rem", maxWidth: "26rem" }}>
          <TextInput
            type="search"
            label="Search restaurants"
            isLabelHidden
            placeholder="Search by name or cuisine"
            startIcon="search"
            value={query}
            onChange={setQuery}
          />
        </StackItem>
        <Text type="supporting" color="secondary" aria-live="polite">
          {shown.length} of {restaurants.length} restaurants
        </Text>
      </HStack>
      <HStack gap={2} wrap="wrap" role="group" aria-label="Filter by cuisine">
        {[ALL, ...CUISINES].map((c) => (
          <Token
            key={c}
            label={c}
            size="lg"
            color={cuisine === c ? "orange" : "default"}
            description={cuisine === c ? "Selected" : undefined}
            onClick={() => setCuisine(c)}
          />
        ))}
      </HStack>
      {shown.length ? (
        <Grid columns={{ minWidth: 260, repeat: "fill" }} gap={4}>
          {shown.map((r, i) => (
            <RestaurantCard key={r.restaurant_id} r={r} isPriority={i < 4} />
          ))}
        </Grid>
      ) : (
        <EmptyState title="No restaurants match" description="Try another cuisine or clear the search." />
      )}
    </VStack>
  );
}
