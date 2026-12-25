// Which real restaurants and dishes a tool result mentions. Used by the scorer to check that an alternative Genie
// offers is real: it must be a name that appeared in THAT turn's tool results (a search result, a menu, or the
// "closest restaurants" list inside a RESTAURANT_NOT_FOUND error), not something the model made up.
import type { Catalog } from "./intents.ts";

/** Dish names without the size suffix: "Egg Biryani (Large)" -> "egg biryani". */
export const baseDishName = (name: string) => name.replace(/\s*\([^)]*\)\s*$/, "").trim().toLowerCase();

const cache = new WeakMap<Catalog, { restaurants: string[]; dishes: string[] }>();

function namesOfCatalog(catalog: Catalog) {
  let c = cache.get(catalog);
  if (!c) {
    c = {
      restaurants: [...new Set([...catalog.restaurants.values()].map((r) => r.name.toLowerCase()))],
      dishes: [...new Set([...catalog.dishes.values()].map((d) => baseDishName(d.name)))],
    };
    cache.set(catalog, c);
  }
  return c;
}

/** Lower-case names of catalog restaurants and dishes found in the text of a tool result. */
export function namesIn(text: string, catalog: Catalog): string[] {
  const t = text.toLowerCase();
  const { restaurants, dishes } = namesOfCatalog(catalog);
  // A restaurant name is only a name when the next character does not continue the number ("Chaat Hub 1" vs "Chaat Hub 12").
  const hasRestaurant = (n: string) => {
    for (let i = t.indexOf(n); i !== -1; i = t.indexOf(n, i + 1)) if (!/\d/.test(t[i + n.length] ?? "")) return true;
    return false;
  };
  return [...restaurants.filter(hasRestaurant), ...dishes.filter((d) => t.includes(d))];
}

/** Does the reply contain this name as a whole name (not as the start of a longer number)? */
export function replyHasName(reply: string, name: string): boolean {
  const t = reply.toLowerCase().replace(/[\u2018\u2019\u02BC]/g, "'");
  for (let i = t.indexOf(name); i !== -1; i = t.indexOf(name, i + 1)) if (!/\d/.test(t[i + name.length] ?? "")) return true;
  return false;
}
