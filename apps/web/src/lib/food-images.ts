// Food photos in public/food (made by scripts/optimize-images.mjs from owner-supplied images, see CREDITS.md).
// A dish name maps to its own photo (size words such as "(Combo)" or "(Special)" are ignored), then to its
// cuisine's photo, then to a neutral placeholder.

/** The 46 dataset dish names, as slugs, that have a photo. */
const DISH_SLUGS = new Set([
  "aloo-paratha", "bhel-puri", "butter-chicken", "chettinad-chicken", "chicken-kathi-roll", "chilli-paneer",
  "chocolate-brownie", "chole-bhature", "crab-masala", "dabeli", "dal-makhani", "egg-biryani", "egg-fried-rice",
  "fish-fry", "fruit-custard", "grilled-chicken-bowl", "gulab-jamun", "hyderabadi-chicken-biryani", "idli-sambar",
  "jeera-rice", "kadai-paneer", "kung-pao-chicken", "lemon-rice", "masala-dosa", "medu-vada", "millet-khichdi",
  "mutton-biryani", "mysore-masala-dosa", "paneer-biryani", "paneer-butter-masala", "paneer-tikka-salad",
  "pani-puri", "pav-bhaji", "peanut-chikki", "prawn-curry", "quinoa-salad", "rasmalai", "rava-upma", "rogan-josh",
  "schezwan-fried-rice", "sprouts-chaat", "vada-pav", "veg-dum-biryani", "veg-hakka-noodles", "veg-manchurian",
  "veg-thali",
]);

/** The 8 dataset cuisines, in the order the landing page shows them. */
export const CUISINES = [
  "Biryani", "North Indian", "South Indian", "Chinese", "Street Food", "Healthy", "Seafood", "Desserts",
] as const;

const slug = (s: string) =>
  s.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** "Veg Thali (Coastal) (Combo)" → "veg-thali"; "Masala Dosa (Special)" → "masala-dosa". */
export function dishSlug(name: string): string {
  const base = name.replace(/\s*\((combo|special|small|medium|large|regular|half|full|coastal)\)/gi, "");
  return slug(base);
}

export const PLACEHOLDER_PHOTO = "/food/cuisine-north-indian.webp";

export function cuisinePhoto(cuisine: string | undefined): string {
  if (!cuisine) return PLACEHOLDER_PHOTO;
  const s = slug(cuisine);
  return CUISINES.some((c) => slug(c) === s) ? `/food/cuisine-${s}.webp` : PLACEHOLDER_PHOTO;
}

/** The photo for a dish: its own, else its cuisine's, else the placeholder. */
export function dishPhoto(name: string, cuisine?: string): string {
  const s = dishSlug(name);
  return DISH_SLUGS.has(s) ? `/food/${s}.webp` : cuisinePhoto(cuisine);
}

/** Whether the dish has its own photo (tests and the README coverage table). */
export const hasDishPhoto = (name: string) => DISH_SLUGS.has(dishSlug(name));
