import { describe, expect, it } from "vitest";
import { dishRowSchema, restaurantRowSchema } from "./dataset.js";

const goodDish = {
  id: "D0001",
  restaurant_id: "R001",
  name: "Masala Dosa",
  veg_type: "veg",
  jain_friendly: true,
  spice_level: 2,
  allergens: ["dairy"],
  price: 120,
  prep_minutes: 15,
  rating: 4.4,
};

const goodRestaurant = {
  id: "R001",
  name: "Test Kitchen",
  city: "Bengaluru",
  cuisine: "South Indian",
  description: "Crisp dosas.",
  lat: 12.97,
  lng: 77.59,
  rating: 4.2,
  open_hours: "10:00-23:00",
  is_open: true,
  price_band: 2,
};

describe("dishRowSchema", () => {
  it("accepts a valid dish, including spice_level 0 (not spicy)", () => {
    expect(dishRowSchema.safeParse(goodDish).success).toBe(true);
    expect(
      dishRowSchema.safeParse({ ...goodDish, spice_level: 0 }).success,
    ).toBe(true);
  });

  it.each([
    ["spice_level 7", { spice_level: 7 }],
    ["spice_level -1", { spice_level: -1 }],
    ["price 0", { price: 0 }],
    ["fractional price", { price: 99.5 }],
    ["rating 6", { rating: 6 }],
    ["unknown allergen", { allergens: ["sesame"] }],
    ["bad id", { id: "X1" }],
    ["unknown veg_type", { veg_type: "vegan" }],
    ["jain dish that is not veg", { jain_friendly: true, veg_type: "egg" }],
    ["extra field", { calories: 300 }],
  ])("rejects %s", (_label, patch) => {
    expect(dishRowSchema.safeParse({ ...goodDish, ...patch }).success).toBe(
      false,
    );
  });
});

describe("restaurantRowSchema", () => {
  it("accepts a valid restaurant", () => {
    expect(restaurantRowSchema.safeParse(goodRestaurant).success).toBe(true);
  });

  it.each([
    ["unknown city", { city: "Kolkata" }],
    ["price_band 5", { price_band: 5 }],
    ["bad open_hours", { open_hours: "10am-11pm" }],
    ["rating -0.1", { rating: -0.1 }],
    ["missing is_open", { is_open: undefined }],
  ])("rejects %s", (_label, patch) => {
    expect(
      restaurantRowSchema.safeParse({ ...goodRestaurant, ...patch }).success,
    ).toBe(false);
  });
});
