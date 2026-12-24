// The public restaurant list (GET /api/public/restaurants?city=): no login, no descriptions, cached by the API.
import "server-only";
import type { PublicRestaurant } from "@/components/RestaurantCard";
import { callApi } from "./api";

export async function loadPublicRestaurants(city: string): Promise<PublicRestaurant[] | null> {
  const res = await callApi<{ restaurants: PublicRestaurant[] }>(
    `/api/public/restaurants?city=${encodeURIComponent(city)}`,
  );
  return res.ok ? res.body.restaurants : null;
}
