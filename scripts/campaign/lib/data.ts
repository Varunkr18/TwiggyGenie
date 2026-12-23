/**
 * Raw dataset loader for the campaign answer keys. Reads data/*.json directly.
 * NEVER import from apps/* or packages/* here: the answer key must be independent of the code under test.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

export type Diet = "veg" | "jain" | "eggetarian" | "nonveg";
export type Allergen =
  | "dairy"
  | "gluten"
  | "soy"
  | "peanut"
  | "tree_nut"
  | "egg"
  | "shellfish";

export interface Restaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}
export interface Dish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  spice_level: number;
  allergens: Allergen[];
  price: number;
  prep_minutes: number;
  rating: number;
}
export interface Intent {
  id: number;
  profile: { diet: string; allergens: string[]; city: string };
  text: string;
  expect: Record<string, unknown>;
}

const read = <T>(f: string): T =>
  JSON.parse(readFileSync(join(ROOT, "data", f), "utf8")) as T;

export const restaurants: Restaurant[] = read("restaurants.json");
export const dishes: Dish[] = read("dishes.json");
export const intents: Intent[] = read("intents.json");

export const restaurantById = new Map(restaurants.map((r) => [r.id, r]));
export const dishById = new Map(dishes.map((d) => [d.id, d]));
export const dishesByRestaurant = new Map<string, Dish[]>();
for (const d of dishes) {
  const list = dishesByRestaurant.get(d.restaurant_id) ?? [];
  list.push(d);
  dishesByRestaurant.set(d.restaurant_id, list);
}

export const CITIES = [
  "Bengaluru",
  "Mumbai",
  "Delhi",
  "Hyderabad",
  "Chennai",
  "Pune",
] as const;
export type City = (typeof CITIES)[number];
export const DIETS: Diet[] = ["veg", "jain", "eggetarian", "nonveg"];
export const ALLERGENS: Allergen[] = [
  "dairy",
  "gluten",
  "soy",
  "peanut",
  "tree_nut",
  "egg",
  "shellfish",
];

/** City centre = the average lat/lng of that city's restaurants (PLAN §7), computed from raw data. */
export const cityCentre = new Map<string, { lat: number; lng: number }>();
for (const c of CITIES) {
  const rs = restaurants.filter((r) => r.city === c);
  cityCentre.set(c, {
    lat: rs.reduce((s, r) => s + r.lat, 0) / rs.length,
    lng: rs.reduce((s, r) => s + r.lng, 0) / rs.length,
  });
}

/** Independent haversine (km), Earth radius 6371. */
export function haversineKm(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
): number {
  const rad = (x: number) => (x * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}
