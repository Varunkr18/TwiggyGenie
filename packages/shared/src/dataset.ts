import { z } from "zod";

/** The 6 cities in the dataset (docs/PLAN.md section 5). */
export const CITIES = [
  "Bengaluru",
  "Mumbai",
  "Delhi",
  "Hyderabad",
  "Chennai",
  "Pune",
] as const;
export const citySchema = z.enum(CITIES);
export type City = z.infer<typeof citySchema>;

/** Diets a profile can have (docs/PLAN.md sections 6-8). */
export const DIETS = ["veg", "jain", "eggetarian", "nonveg"] as const;
export const dietSchema = z.enum(DIETS);
export type Diet = z.infer<typeof dietSchema>;

/** Allergen tags used in data/dishes.json. */
export const ALLERGENS = [
  "dairy",
  "gluten",
  "soy",
  "peanut",
  "tree_nut",
  "egg",
  "shellfish",
] as const;
export const allergenSchema = z.enum(ALLERGENS);
export type Allergen = z.infer<typeof allergenSchema>;

export const VEG_TYPES = ["veg", "egg", "nonveg"] as const;
export const vegTypeSchema = z.enum(VEG_TYPES);
export type VegType = z.infer<typeof vegTypeSchema>;

const rating = z.number().min(0).max(5);
const openHours = z
  .string()
  .regex(
    /^([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d$/,
    "expected HH:MM-HH:MM",
  );

/** One row of data/restaurants.json. */
export const restaurantRowSchema = z.strictObject({
  id: z.string().regex(/^R\d{3}$/, "expected R001-style id"),
  name: z.string().min(1),
  city: citySchema,
  cuisine: z.string().min(1),
  description: z.string(),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  rating,
  open_hours: openHours,
  is_open: z.boolean(),
  price_band: z.int().min(1).max(4),
});
export type RestaurantRow = z.infer<typeof restaurantRowSchema>;

/** One row of data/dishes.json. spice_level 0 means "not spicy" (430 dishes use it). */
export const dishRowSchema = z
  .strictObject({
    id: z.string().regex(/^D\d{4}$/, "expected D0001-style id"),
    restaurant_id: z.string().regex(/^R\d{3}$/, "expected R001-style id"),
    name: z.string().min(1),
    veg_type: vegTypeSchema,
    jain_friendly: z.boolean(),
    spice_level: z.int().min(0).max(5),
    allergens: z.array(allergenSchema),
    price: z.int().positive(),
    prep_minutes: z.int().positive(),
    rating,
  })
  .refine((d) => !d.jain_friendly || d.veg_type === "veg", {
    message: "a jain_friendly dish must be veg",
    path: ["jain_friendly"],
  });
export type DishRow = z.infer<typeof dishRowSchema>;
