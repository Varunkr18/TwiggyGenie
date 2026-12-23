import type { Diet, ErrorCode } from "@twiggy/shared";

/** A broken rule: the code and an agent-readable message that says what to do next. */
export interface Violation {
  code: ErrorCode;
  message: string;
}

export interface GuardProfile {
  city: string;
  diet: Diet;
  allergens: string[];
  budget: number;
  lat: number;
  lng: number;
}

export interface GuardRestaurant {
  id: string;
  name: string;
  city: string;
  isOpen: boolean;
  lat: number;
  lng: number;
}

export interface GuardDish {
  id: string;
  restaurantId: string;
  name: string;
  vegType: "veg" | "egg" | "nonveg";
  jainFriendly: boolean;
  allergens: string[];
  price: number;
  prepMinutes: number;
}

export const violation = (code: ErrorCode, message: string): Violation => ({
  code,
  message: `${code}: ${message}`,
});
