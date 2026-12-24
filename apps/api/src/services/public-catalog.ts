// Public, read-only restaurant list for the landing and restaurant pages (no login).
// No user data, no carts, and no restaurant descriptions (raw or cleaned): only facts from our own columns.
import { CITIES, type City } from "@twiggy/shared";
import { etaMinutes, isOpenNow, travelMinutes } from "../guardrails/index.js";
import type { Conn } from "./data.js";
import { cityMenus } from "./data.js";
import { cityCentre } from "../users/service.js";
import type { Db } from "../db/index.js";

export interface PublicRestaurant {
  restaurant_id: string;
  name: string;
  cuisine: string;
  rating: number;
  price_band: number;
  is_open: boolean;
  open_now: boolean;
  open_hours: string;
  /** Opens in the evening and closes after midnight (e.g. 18:00-02:00). */
  night_only: boolean;
  /** Soonest dish ETA to the city centre (prep + travel). */
  eta_minutes: number;
  avg_dish_price: number;
  dish_count: number;
  veg_dish_count: number;
}

export interface PublicRestaurantsOutput {
  city: City;
  restaurants: PublicRestaurant[];
}

/** Case-insensitive match against the 6 dataset cities, or null. */
export function publicCity(raw: unknown): City | null {
  if (typeof raw !== "string") return null;
  const v = raw.trim().toLowerCase();
  return CITIES.find((c) => c.toLowerCase() === v) ?? null;
}

/** Whether "HH:MM-HH:MM" opens at 17:00 or later and crosses midnight. */
export function isNightOnly(openHours: string): boolean {
  const m = /^(\d{2}):(\d{2})-(\d{2}):(\d{2})$/.exec(openHours);
  if (!m) return false;
  const start = Number(m[1]) * 60 + Number(m[2]);
  const end = Number(m[3]) * 60 + Number(m[4]);
  return start >= 17 * 60 && end < start;
}

export async function publicRestaurants(
  db: Db | Conn,
  city: City,
  now: Date,
): Promise<PublicRestaurantsOutput> {
  const [menus, centre] = await Promise.all([cityMenus(db, city), cityCentre(db as Db, city)]);
  const restaurants = menus.map(({ restaurant: r, dishes }) => {
    const travel = travelMinutes(r, centre);
    const prep = dishes.length ? Math.min(...dishes.map((d) => d.prepMinutes)) : 0;
    const total = dishes.reduce((s, d) => s + d.price, 0);
    return {
      restaurant_id: r.id,
      name: r.name,
      cuisine: r.cuisine,
      rating: r.rating,
      price_band: r.priceBand,
      is_open: r.isOpen,
      open_now: isOpenNow(r.openHours, now),
      open_hours: r.openHours,
      night_only: isNightOnly(r.openHours),
      eta_minutes: etaMinutes(prep, travel),
      avg_dish_price: dishes.length ? Math.round(total / dishes.length) : 0,
      dish_count: dishes.length,
      veg_dish_count: dishes.filter((d) => d.vegType === "veg").length,
    };
  });
  restaurants.sort(
    (a, b) =>
      Number(b.is_open) - Number(a.is_open) ||
      b.rating - a.rating ||
      a.eta_minutes - b.eta_minutes ||
      a.restaurant_id.localeCompare(b.restaurant_id),
  );
  return { city, restaurants };
}
