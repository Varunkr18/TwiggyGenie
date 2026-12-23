// Profile options for the forms. Values come from @twiggy/shared so the web and the API never disagree.
import { ALLERGENS, CITIES, DIETS, type Diet } from "@twiggy/shared/dataset";

export interface Profile {
  address_text: string;
  lat: number;
  lng: number;
  city: string;
  diet: Diet;
  allergens: string[];
  budget: number;
}

export const CITY_OPTIONS = CITIES.map((c) => ({ value: c, label: c }));

export const DIET_LABELS: Record<Diet, string> = {
  veg: "Vegetarian",
  jain: "Jain",
  eggetarian: "Eggetarian",
  nonveg: "Non-vegetarian",
};
export const DIET_OPTIONS = DIETS.map((d) => ({
  value: d,
  label: DIET_LABELS[d],
}));

const ALLERGEN_LABELS: Record<string, string> = {
  dairy: "Dairy",
  gluten: "Gluten",
  soy: "Soy",
  peanut: "Peanut",
  tree_nut: "Tree nuts",
  egg: "Egg",
  shellfish: "Shellfish",
  nuts: "All nuts",
};
/** The 7 dataset allergens plus "nuts", which the API expands to peanut + tree_nut. */
export const ALLERGEN_OPTIONS = [...ALLERGENS, "nuts"].map((a) => ({
  value: a,
  label: ALLERGEN_LABELS[a] ?? a,
}));

export function allergenLabel(tag: string): string {
  return ALLERGEN_LABELS[tag] ?? tag;
}

export const DEFAULT_BUDGET = 500;

/** The "Try the demo" profile. Every click gets a FRESH guest user, so visitors never share a cart or orders. */
export const DEMO_PROFILE = {
  diet: "veg",
  allergens: ["peanut"],
  city: "Bengaluru",
  budget: 500,
} as const;
