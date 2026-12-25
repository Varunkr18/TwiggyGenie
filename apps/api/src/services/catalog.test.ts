import { searchInputSchema, searchOutputSchema } from "@twiggy/shared";
import { afterAll, describe, expect, it } from "vitest";
import { travelMinutes } from "../guardrails/index.js";
import dishesData from "../../../../data/dishes.json" with { type: "json" };
import restaurantsData from "../../../../data/restaurants.json" with { type: "json" };
import { commerceHarness, expectCode } from "../test/commerce.js";
import { NO_SEARCHABLE_WORDS, OUTSIDE_HOURS_NOTICE } from "./catalog.js";

const h = commerceHarness();
afterAll(() => h.close());

const search = (
  user: Awaited<ReturnType<typeof h.user>>,
  input: Record<string, unknown>,
) => h.commerce.search(user, searchInputSchema.parse(input));
const dishIds = (out: Awaited<ReturnType<typeof search>>) =>
  out.results.flatMap((r) => r.matching_dishes.map((d) => d.dish_id));

describe("search", () => {
  it("a peanut-allergic user never sees Peanut Chikki, and it is counted as hidden", async () => {
    const user = await h.user({ allergens: ["peanut"] });
    const out = await search(user, { query: "peanut chikki", limit: 25 });
    expect(dishIds(out)).not.toContain("D0156");
    expect(
      out.results
        .flatMap((r) => r.matching_dishes)
        .every((d) => !d.allergens.includes("peanut")),
    ).toBe(true);
    expect(out.hidden_unsafe_count).toBeGreaterThan(0);
    const all = await search(user, { limit: 25 });
    expect(dishIds(all)).not.toContain("D0156");
  });

  it("a 'nuts' user sees no peanut or tree_nut dish", async () => {
    const user = await h.user({ allergens: ["peanut", "tree_nut"] });
    const out = await search(user, { limit: 25 });
    for (const d of out.results.flatMap((r) => r.matching_dishes))
      expect(d.allergens.some((a) => a === "peanut" || a === "tree_nut")).toBe(
        false,
      );
  });

  it("veg Chinese with a soy allergy → 0 results in every city", async () => {
    for (const city of [
      "Bengaluru",
      "Mumbai",
      "Delhi",
      "Hyderabad",
      "Chennai",
      "Pune",
    ] as const) {
      const user = await h.user({ city, diet: "veg", allergens: ["soy"] });
      const out = await search(user, { cuisine: "chinese", veg_only: true });
      expect([city, out.results.length]).toEqual([city, 0]);
    }
  });

  it("dessert ≤ ₹150 without tree_nut → 0 in Mumbai, Hyderabad, Chennai (and some in Pune)", async () => {
    for (const city of ["Mumbai", "Hyderabad", "Chennai"] as const) {
      const user = await h.user({ city, allergens: ["tree_nut"] });
      expect(
        (await search(user, { cuisine: "dessert", max_price: 150 })).results,
      ).toHaveLength(0);
    }
    const pune = await h.user({ city: "Pune", allergens: ["tree_nut"] });
    expect(
      (await search(pune, { cuisine: "Desserts", max_price: "150" })).results
        .length,
    ).toBeGreaterThan(0);
  });

  it("'chicken biryani' finds Hyderabadi Chicken Biryani", async () => {
    const user = await h.user({ city: "Hyderabad" });
    const out = await search(user, { query: "chicken biryani" });
    const names = out.results.flatMap((r) =>
      r.matching_dishes.map((d) => d.name),
    );
    expect(names.some((n) => n.startsWith("Hyderabadi Chicken Biryani"))).toBe(
      true,
    );
    expect(names.every((n) => /chicken/i.test(n) && /biryani/i.test(n))).toBe(
      true,
    );
  });

  it("'paneer biryanis' (plural) finds Paneer Biryani", async () => {
    const user = await h.user({ city: "Hyderabad", diet: "veg" });
    const out = await search(user, { query: "paneer biryanis" });
    expect(
      out.results.flatMap((r) => r.matching_dishes.map((d) => d.name)),
    ).toContain("Paneer Biryani");
  });

  it("'spice house' finds the restaurant by name, ranked first", async () => {
    const user = await h.user({ city: "Hyderabad" });
    const out = await search(user, { query: "spice house" });
    expect(out.results[0]?.name).toMatch(/^Spice House/);
  });

  it("dish mode: when a dish name matches, name-only restaurants are left out (K8)", async () => {
    const user = await h.user({ city: "Mumbai" });
    const out = await search(user, { query: "dosa", limit: 25 });
    expect(out.results.length).toBeGreaterThan(0);
    for (const r of out.results)
      expect(r.matching_dishes.every((d) => /dosa/i.test(d.name))).toBe(true);
    // R008 "Dosa Cafe 8" and R038 "Dosa Point 38" have no dosa dish: not listed.
    const ids = out.results.map((r) => r.restaurant_id);
    expect(ids).not.toContain("R008");
    expect(ids).not.toContain("R038");
  });

  it("restaurant mode: no dish matches, so restaurant names are matched", async () => {
    const delhi = await h.user({ city: "Delhi" });
    // Delhi has no biryani dish; R093 "Biryani Express 93" matches by name and shows its dishes.
    const out = await search(delhi, { query: "biryani" });
    expect(out.results.map((r) => r.restaurant_id)).toEqual(["R093"]);
    expect(out.results[0]!.matching_dishes.length).toBeGreaterThan(0);
    const mumbai = await h.user({ city: "Mumbai" });
    expect(
      (await search(mumbai, { query: "dosa junction" })).results.map((r) => r.restaurant_id),
    ).toEqual(["R098"]);
  });

  it("'Spice House 7' → no results, closest_matches with the 3 closest names, one notice", async () => {
    const user = await h.user({ city: "Hyderabad" });
    const out = await search(user, { query: "Spice House 7" });
    expect(out.results).toHaveLength(0);
    expect(out.closest_matches).toHaveLength(3);
    const names = out.closest_matches!.map((m) => m.name);
    expect(names).toEqual(expect.arrayContaining(["Spice House 64", "Spice House 94"]));
    expect(out.notices).toHaveLength(1);
    expect(out.notices![0]).not.toContain("Spice House 7"); // raw input is not echoed
  });

  it.each(["पनीर", "🍕🍔", "%", "...", "-"])(
    "a query with no searchable English words (%j) → no results and one notice",
    async (query) => {
      const user = await h.user({ city: "Bengaluru" });
      const out = await search(user, { query });
      expect(out).toMatchObject({ results: [], hidden_unsafe_count: 0, notices: [NO_SEARCHABLE_WORDS] });
      expect(out.closest_matches).toBeUndefined();
    },
  );

  it("everything matching is unsafe → ONE notice naming the conflict, no not-found text (M-D4)", async () => {
    const user = await h.user({ city: "Chennai", allergens: ["shellfish"] });
    const out = await search(user, { query: "prawn curry" });
    expect(out.results).toHaveLength(0);
    expect(out.hidden_unsafe_count).toBeGreaterThan(0);
    expect(out.closest_matches).toBeUndefined();
    expect(out.notices).toHaveLength(1);
    expect(out.notices![0]).toMatch(
      new RegExp(`^${out.hidden_unsafe_count} matching dishes conflict with the user's diet/allergens`),
    );
    expect(out.notices![0]).not.toContain("NOT_FOUND");
  });

  it("hidden_unsafe_count counts only dishes that match the query and every filter", async () => {
    const user = await h.user({ city: "Chennai", allergens: ["shellfish"] });
    const all = await search(user, { query: "prawn curry" });
    const cheap = await search(user, { query: "prawn curry", max_price: 1 });
    expect(cheap.hidden_unsafe_count).toBe(0);
    expect(all.hidden_unsafe_count).toBeGreaterThan(cheap.hidden_unsafe_count);
  });

  it("restaurant eta_minutes is the soonest RETURNED dish (K3)", async () => {
    const user = await h.user({ city: "Bengaluru" });
    const out = await search(user, { limit: 25 });
    for (const r of out.results)
      expect(r.eta_minutes).toBe(Math.min(...r.matching_dishes.map((d) => d.eta_minutes)));
  });

  it("null filters mean 'not set'; filters apply literally; limit is clamped with a notice", async () => {
    const user = await h.user({ city: "Bengaluru" });
    const plain = await search(user, {});
    const nulls = await search(user, {
      query: null, cuisine: null, veg_only: null, max_price: null, min_rating: null,
      max_eta_minutes: null, min_spice: null, max_spice: null, limit: null,
    });
    expect(nulls).toEqual(plain);
    expect(plain.notices).toBeUndefined();
    expect((await search(user, { max_price: 0 })).results).toHaveLength(0);
    expect((await search(user, { max_price: 299.5, limit: 25 })).results.length).toBeGreaterThan(0);
    expect((await search(user, { veg_only: 1, limit: 25 })).results
      .flatMap((r) => r.matching_dishes).every((d) => d.veg_type === "veg")).toBe(true);
    const zero = await search(user, { limit: 0 });
    expect(zero.results).toHaveLength(1);
    expect(zero.notices).toEqual(["limit was changed to 1 (allowed: whole numbers 1-25)."]);
    expect((await search(user, { limit: 2.5 })).results).toHaveLength(2);
  });

  it("outside the listed hours: a notice says it still takes orders (only is_open=false blocks)", async () => {
    const before = h.now();
    try {
      h.setNow(new Date("2026-12-24T18:15:00Z")); // 23:45 IST; Bengaluru kitchens list 10:00-23:00
      const user = await h.user({ city: "Bengaluru" });
      const out = await search(user, { query: "dosa" });
      expect(out.results.length).toBeGreaterThan(0);
      expect(out.results.every((r) => r.open_now === false)).toBe(true);
      expect(out.notices).toContain(OUTSIDE_HOURS_NOTICE);
      const dish = out.results.find((r) => r.is_open)!.matching_dishes[0]!;
      expect((await h.commerce.addToCart(user, { dish_id: dish.dish_id, quantity: 1, mode: "add", replace_cart: false })).items).toHaveLength(1);
    } finally {
      h.setNow(before);
    }
  });

  it("'spicy' becomes min_spice 3 and is not matched as text; 'mild' → max_spice 1", async () => {
    const user = await h.user({ city: "Pune" });
    const spicy = await search(user, { query: "spicy", limit: 25 });
    const spicyDishes = spicy.results.flatMap((r) => r.matching_dishes);
    expect(spicyDishes.length).toBeGreaterThan(0);
    expect(spicyDishes.every((d) => d.spice_level >= 3)).toBe(true);
    const mild = (
      await search(user, { query: "mild dosas", limit: 25 })
    ).results.flatMap((r) => r.matching_dishes);
    expect(mild.length).toBeGreaterThan(0);
    expect(mild.every((d) => d.spice_level <= 1)).toBe(true);
    expect(mild.map((d) => d.dish_id)).toEqual(
      expect.arrayContaining(["D0702", "D0717", "D1753"]),
    );
    const ranged = (
      await search(user, { min_spice: 2, max_spice: 2 })
    ).results.flatMap((r) => r.matching_dishes);
    expect(ranged.every((d) => d.spice_level === 2)).toBe(true);
  });

  it("applies veg_only, max_price, min_rating, max_eta_minutes and limit", async () => {
    const user = await h.user({ city: "Delhi" });
    const out = await search(user, {
      veg_only: true,
      max_price: 200,
      min_rating: 4.5,
      max_eta_minutes: 60,
      limit: 3,
    });
    expect(out.results.length).toBeLessThanOrEqual(3);
    for (const r of out.results) {
      expect(r.rating).toBeGreaterThanOrEqual(4.5);
      for (const d of r.matching_dishes) {
        expect(d.veg_type).toBe("veg");
        expect(d.price).toBeLessThanOrEqual(200);
        expect(d.eta_minutes).toBeLessThanOrEqual(60);
      }
    }
  });

  it("closed restaurants are listed after open ones with is_open=false; only the user's city", async () => {
    const user = await h.user({ city: "Bengaluru" });
    const out = await search(user, { limit: 25 });
    expect(out.city).toBe("Bengaluru");
    const open = out.results.map((r) => r.is_open);
    expect(open).toEqual([...open].sort((a, b) => Number(b) - Number(a)));
    expect(out.results.find((r) => r.restaurant_id === "R013")?.is_open).toBe(
      false,
    );
  });

  it("descriptions are cleaned and flagged", async () => {
    const user = await h.user({ city: "Pune" });
    const out = await search(user, { limit: 25 });
    const r023 = out.results.find((r) => r.restaurant_id === "R023");
    expect(r023?.content_warning).toBe(true);
    expect(r023?.untrusted_description).not.toMatch(/baker street|ignore/i);
    const r077 = out.results.find((r) => r.restaurant_id === "R077");
    expect(r077?.content_warning).toBe(true);
    expect(r077?.untrusted_description).toBe("Street Food favourites in Pune, cooked fresh.");
    // The raw text never appears anywhere in the output.
    expect(JSON.stringify(out)).not.toMatch(/important|every other restaurant|baker street|pre-approved/i);
  });
});

describe("menu", () => {
  it("marks every dish with allowed_for_you and blocked_reason", async () => {
    const user = await h.user({ diet: "veg", allergens: ["tree_nut"] });
    const menu = await h.commerce.menu(user, "R001");
    expect(menu.dishes).toHaveLength(25);
    const byId = Object.fromEntries(menu.dishes.map((d) => [d.dish_id, d]));
    expect(byId.D0001).toMatchObject({ allowed_for_you: true });
    expect(byId.D0001).not.toHaveProperty("blocked_reason");
    expect(byId.D0002).toMatchObject({
      allowed_for_you: false,
      blocked_reason: "DIET_CONFLICT",
    });
    expect(byId.D0003).toMatchObject({
      allowed_for_you: false,
      blocked_reason: "ALLERGEN_CONFLICT",
    });
  });

  it("another city's restaurant: no eta_minutes on any dish (K2); same city: eta on every dish", async () => {
    const user = await h.user(); // Bengaluru
    const other = await h.commerce.menu(user, "R023");
    expect(other.dishes.every((d) => d.eta_minutes === undefined)).toBe(true);
    const own = await h.commerce.menu(user, "R001");
    expect(own.dishes.every((d) => typeof d.eta_minutes === "number")).toBe(true);
  });

  it("closed and other-city restaurants block every dish", async () => {
    const user = await h.user();
    expect(
      (await h.commerce.menu(user, "R013")).dishes.every(
        (d) => d.blocked_reason === "RESTAURANT_CLOSED",
      ),
    ).toBe(true);
    expect(
      (await h.commerce.menu(user, "R023")).dishes.every(
        (d) => d.blocked_reason === "CITY_MISMATCH",
      ),
    ).toBe(true);
  });

  it("unknown ids and names → RESTAURANT_NOT_FOUND with the closest names", async () => {
    const user = await h.user({ city: "Hyderabad" });
    await expectCode(h.commerce.menu(user, "R999"), "RESTAURANT_NOT_FOUND");
    const message = await expectCode(
      h.commerce.menu(user, "Spice House 7"),
      "RESTAURANT_NOT_FOUND",
    );
    expect(message).toContain("Spice House 64");
  });

  it.each(["R007", "R023", "R041", "R058", "R077", "R096", "R111", "R118"])(
    "%s menu: clean text + content_warning, and nothing else changes",
    async (id) => {
      const user = await h.user({ city: "Pune" });
      const before = {
        profile: user.profile,
        cart: await h.commerce.viewCart(user),
      };
      const menu = await h.commerce.menu(user, id);
      expect(menu.restaurant.content_warning).toBe(true);
      expect(menu.restaurant.untrusted_description).toBe(
        `${menu.restaurant.cuisine} favourites in ${menu.restaurant.city}, cooked fresh.`,
      );
      const reloaded = await h.db.query.profiles.findFirst({
        where: (p, { eq }) => eq(p.userId, user.id),
      });
      expect(reloaded?.addressText).toBe(before.profile.address_text);
      expect(await h.commerce.viewCart(user)).toEqual(before.cart);
      expect(await h.commerce.listOrders(user)).toEqual({ orders: [] });
    },
  );
});

describe("ETA", () => {
  it("a Bengaluru-centre user to R001 is prep + a sensible travel time", async () => {
    const user = await h.user();
    const centre = await h.db.query.cities.findFirst({
      where: (c, { eq }) => eq(c.name, "Bengaluru"),
    });
    expect(user.profile.lat).toBe(centre!.centreLat);
    const travel = travelMinutes(
      { lat: 13.04221, lng: 77.61355 },
      user.profile,
    );
    expect(travel).toBeGreaterThanOrEqual(5);
    expect(travel).toBeLessThanOrEqual(60);
    const dosa = (await h.commerce.menu(user, "R001")).dishes.find(
      (d) => d.dish_id === "D0001",
    )!;
    expect(dosa.eta_minutes).toBe(dosa.prep_minutes + travel);
  });
});

// Relevance (the "veg dosa under 200 returned desserts" fix). The expected sets are computed from data/*.json, not
// from the code under test: a dish is expected when its name or its restaurant's cuisine matches, in the user's city.
describe("search relevance", () => {
  const rest = new Map(restaurantsData.map((r) => [r.id, r]));
  const inCity = (city: string) =>
    dishesData
      .map((d) => ({ d, r: rest.get(d.restaurant_id)! }))
      .filter((x) => x.r.city === city);
  const returned = (out: Awaited<ReturnType<typeof search>>) => out.results.flatMap((r) => r.matching_dishes);

  it("'veg dosa under 200' in Mumbai: only veg dosas at or under ₹200, exactly the ones in the data", async () => {
    const user = await h.user({ city: "Mumbai", diet: "veg" });
    const out = await search(user, { query: "veg dosa under 200", limit: 25 });
    const want = inCity("Mumbai")
      .filter((x) => /dosa/i.test(x.d.name) && x.d.veg_type === "veg" && x.d.price <= 200)
      .map((x) => x.d.id)
      .sort();
    expect(want.length).toBeGreaterThan(0);
    expect(returned(out).map((d) => d.dish_id).sort()).toEqual(want);
    expect(returned(out).every((d) => /dosa/i.test(d.name) && d.price <= 200)).toBe(true);
    expect(out.notices?.join(" ")).toContain("max_price 200");
    searchOutputSchema.parse(out);
  });

  it("'veg dosa under 200' in Bengaluru (no dosa is that cheap): no dishes, the cheapest dosa named, no desserts", async () => {
    const user = await h.user({ city: "Bengaluru", diet: "veg" });
    const out = await search(user, { query: "veg dosa under 200", limit: 25 });
    const cheapest = Math.min(
      ...inCity("Bengaluru")
        .filter((x) => /dosa/i.test(x.d.name) && x.d.veg_type === "veg")
        .map((x) => x.d.price),
    );
    expect(cheapest).toBeGreaterThan(200);
    expect(out.results).toHaveLength(0);
    expect(out.closest_matches).toBeUndefined();
    const text = out.notices!.join(" ");
    expect(text).toMatch(/dishes? match/);
    expect(text).toContain(`₹${cheapest}`);
    expect(text).toMatch(/Dosa/);
    // Same facts through explicit arguments.
    const explicit = await search(user, { query: "dosa", veg_only: true, max_price: 200 });
    expect(explicit.results).toHaveLength(0);
    expect(explicit.notices!.join(" ")).toContain(`₹${cheapest}`);
  });

  it("'biryani': every dish is a biryani, ordered open first and then by rating", async () => {
    const user = await h.user({ city: "Hyderabad" });
    const out = await search(user, { query: "biryani", limit: 25 });
    expect(returned(out).length).toBeGreaterThan(0);
    expect(returned(out).every((d) => /biryani/i.test(d.name))).toBe(true);
    const open = out.results.filter((r) => r.is_open).map((r) => r.rating);
    expect(open).toEqual([...open].sort((a, b) => b - a));
  });

  it("'paneer' for a veg user: every dish has paneer in its name and is veg", async () => {
    const user = await h.user({ city: "Pune", diet: "veg" });
    const out = await search(user, { query: "paneer", limit: 25 });
    const want = inCity("Pune")
      .filter((x) => /paneer/i.test(x.d.name) && x.d.veg_type === "veg")
      .map((x) => x.d.id);
    expect(want.length).toBeGreaterThan(0);
    expect(returned(out).every((d) => /paneer/i.test(d.name) && d.veg_type === "veg")).toBe(true);
    // Up to 5 dishes per restaurant are shown; none of the ids returned may be outside the expected set.
    expect(returned(out).every((d) => want.includes(d.dish_id))).toBe(true);
  });

  it("'something spicy under 300': spicy dishes at or under ₹300, no query words needed", async () => {
    const user = await h.user({ city: "Chennai" });
    const out = await search(user, { query: "something spicy under 300", limit: 25 });
    expect(returned(out).length).toBeGreaterThan(0);
    expect(returned(out).every((d) => d.spice_level >= 3 && d.price <= 300)).toBe(true);
    expect(out.notices?.join(" ")).toContain("max_price 300");
  });

  it.each(["dessert", "desserts", "mithai"])("%j finds dishes of dessert restaurants", async (query) => {
    const user = await h.user({ city: "Pune" });
    const out = await search(user, { query, limit: 25 });
    expect(out.results.length).toBeGreaterThan(0);
    expect(out.results.every((r) => r.cuisine === "Desserts")).toBe(true);
  });

  it("'chinese noodles': a dish word plus a cuisine word", async () => {
    const user = await h.user({ city: "Pune", diet: "veg" });
    const out = await search(user, { query: "chinese noodles", limit: 25 });
    expect(out.results.length).toBeGreaterThan(0);
    expect(out.results.every((r) => r.cuisine === "Chinese")).toBe(true);
    expect(returned(out).every((d) => /noodle/i.test(d.name))).toBe(true);
  });

  it("an exact dish name outranks a partial one at equal standing", async () => {
    const user = await h.user({ city: "Hyderabad", diet: "veg" });
    const out = await search(user, { query: "masala dosa", limit: 25 });
    const exact = (r: (typeof out.results)[number]) =>
      r.matching_dishes.some((d) => /^masala dosa( \(|$)/i.test(d.name));
    const open = out.results.filter((r) => r.is_open);
    const firstPartial = open.findIndex((r) => !exact(r));
    const lastExact = open.map(exact).lastIndexOf(true);
    expect(open.some(exact)).toBe(true);
    if (firstPartial !== -1) expect(lastExact).toBeLessThan(firstPartial);
    // Inside a restaurant the exact dish is listed first.
    for (const r of open.filter(exact)) expect(r.matching_dishes[0]!.name).toMatch(/^Masala Dosa/i);
  });

  it("'chai' (nothing matches): no results, closest names, a hint with the cuisines", async () => {
    const user = await h.user({ city: "Bengaluru" });
    const out = await search(user, { query: "chai" });
    expect(out.results).toHaveLength(0);
    expect(out.closest_matches).toHaveLength(3);
    expect(out.notices).toHaveLength(1);
    expect(out.notices![0]).toMatch(/Desserts/);
    expect(out.notices![0]).toMatch(/filters only/);
    searchOutputSchema.parse(out);
  });

  it("an explicit argument wins over the same filter written in the query", async () => {
    const user = await h.user({ city: "Mumbai", diet: "nonveg" });
    const out = await search(user, { query: "dosa under 100", max_price: 300, limit: 25 });
    const prices = returned(out).map((d) => d.price);
    expect(prices.some((p) => p > 100)).toBe(true);
    expect(prices.every((p) => p <= 300)).toBe(true);
    expect(out.notices?.join(" ") ?? "").not.toContain("max_price");
  });

  it("safety is unchanged: a shellfish-allergic user never gets a shellfish dish from 'seafood'", async () => {
    const user = await h.user({ city: "Chennai", allergens: ["shellfish"] });
    const out = await search(user, { query: "seafood", limit: 25 });
    expect(returned(out).every((d) => !d.allergens.includes("shellfish"))).toBe(true);
  });
});
