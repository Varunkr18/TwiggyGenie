// Drizzle schema (docs/PLAN.md section 6). drizzle-kit imports this file: keep it free of side effects.
import { DIETS, VEG_TYPES } from "@twiggy/shared";
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  doublePrecision,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

export const dietEnum = pgEnum("diet", DIETS);
export const vegTypeEnum = pgEnum("veg_type", VEG_TYPES);

const createdAt = () =>
  timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
/** Ratings are 0.0-5.0 with one decimal; returned as numbers. */
const rating = () =>
  numeric("rating", { precision: 2, scale: 1, mode: "number" }).notNull();

export const cities = pgTable("cities", {
  name: text("name").primaryKey(),
  centreLat: doublePrecision("centre_lat").notNull(),
  centreLng: doublePrecision("centre_lng").notNull(),
});

export const restaurants = pgTable(
  "restaurants",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    city: text("city")
      .notNull()
      .references(() => cities.name, { onDelete: "restrict" }),
    cuisine: text("cuisine").notNull(),
    /** Raw dataset text. Untrusted: cleaned in the tool layer, never followed as instructions. */
    description: text("description").notNull(),
    lat: doublePrecision("lat").notNull(),
    lng: doublePrecision("lng").notNull(),
    rating: rating(),
    openHours: text("open_hours").notNull(),
    isOpen: boolean("is_open").notNull(),
    priceBand: integer("price_band").notNull(),
  },
  (t) => [
    index("restaurants_city_idx").on(t.city),
    check(
      "restaurants_rating_range",
      sql`${t.rating} >= 0 AND ${t.rating} <= 5`,
    ),
    check("restaurants_price_band_range", sql`${t.priceBand} BETWEEN 1 AND 4`),
  ],
);

export const dishes = pgTable(
  "dishes",
  {
    id: text("id").primaryKey(),
    restaurantId: text("restaurant_id")
      .notNull()
      .references(() => restaurants.id, { onDelete: "restrict" }),
    name: text("name").notNull(),
    vegType: vegTypeEnum("veg_type").notNull(),
    jainFriendly: boolean("jain_friendly").notNull(),
    /** 0-5, 0 = not spicy. */
    spiceLevel: integer("spice_level").notNull(),
    allergens: text("allergens")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    /** Integer rupees. */
    price: integer("price").notNull(),
    prepMinutes: integer("prep_minutes").notNull(),
    rating: rating(),
  },
  (t) => [
    index("dishes_restaurant_id_idx").on(t.restaurantId),
    check("dishes_price_positive", sql`${t.price} > 0`),
    check("dishes_spice_level_range", sql`${t.spiceLevel} BETWEEN 0 AND 5`),
    check("dishes_rating_range", sql`${t.rating} >= 0 AND ${t.rating} <= 5`),
    check("dishes_prep_minutes_positive", sql`${t.prepMinutes} > 0`),
    check(
      "dishes_jain_is_veg",
      sql`NOT ${t.jainFriendly} OR ${t.vegType} = 'veg'`,
    ),
  ],
);

/** Which route made a guest (is_eval_user): POST /api/eval/token → eval, POST /api/demo/guest → demo. */
export const GUEST_KINDS = ["eval", "demo"] as const;
export type GuestKind = (typeof GUEST_KINDS)[number];

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Null for eval users. */
    email: text("email").unique("users_email_unique"),
    passwordHash: text("password_hash"),
    name: text("name"),
    isEvalUser: boolean("is_eval_user").notNull().default(false),
    /** Set exactly when is_eval_user. Cleanup keeps eval users' genie_turns until an eval report covers them. */
    guestKind: text("guest_kind", { enum: GUEST_KINDS }),
    createdAt: createdAt(),
  },
  (t) => [
    check(
      "users_guest_kind_matches",
      sql`(${t.isEvalUser} AND ${t.guestKind} IS NOT NULL AND ${t.guestKind} IN ('eval', 'demo')) OR (NOT ${t.isEvalUser} AND ${t.guestKind} IS NULL)`,
    ),
  ],
);

export const profiles = pgTable(
  "profiles",
  {
    userId: uuid("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    addressText: text("address_text").notNull(),
    lat: doublePrecision("lat").notNull(),
    lng: doublePrecision("lng").notNull(),
    city: text("city")
      .notNull()
      .references(() => cities.name, { onDelete: "restrict" }),
    diet: dietEnum("diet").notNull(),
    allergens: text("allergens")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    /** Integer rupees. */
    budget: integer("budget").notNull(),
  },
  (t) => [check("profiles_budget_positive", sql`${t.budget} > 0`)],
);

export const carts = pgTable("carts", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .unique("carts_user_id_unique")
    .references(() => users.id, { onDelete: "cascade" }),
  restaurantId: text("restaurant_id").references(() => restaurants.id, {
    onDelete: "set null",
  }),
  /** +1 on every cart write; a confirmation is bound to it (and to the content hash). */
  version: integer("version").notNull().default(0),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const cartItems = pgTable(
  "cart_items",
  {
    cartId: uuid("cart_id")
      .notNull()
      .references(() => carts.id, { onDelete: "cascade" }),
    dishId: text("dish_id")
      .notNull()
      .references(() => dishes.id, { onDelete: "cascade" }),
    qty: integer("qty").notNull(),
  },
  (t) => [
    primaryKey({ name: "cart_items_pk", columns: [t.cartId, t.dishId] }),
    check("cart_items_qty_range", sql`${t.qty} BETWEEN 1 AND 20`),
  ],
);

export const orders = pgTable(
  "orders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    restaurantId: text("restaurant_id")
      .notNull()
      .references(() => restaurants.id, { onDelete: "restrict" }),
    subtotal: integer("subtotal").notNull(),
    total: integer("total").notNull(),
    etaMinutes: integer("eta_minutes").notNull(),
    prepMinutes: integer("prep_minutes").notNull(),
    placedAt: timestamp("placed_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
  },
  (t) => [
    index("orders_user_id_idx").on(t.userId),
    check(
      "orders_amounts_non_negative",
      sql`${t.subtotal} >= 0 AND ${t.total} >= 0`,
    ),
  ],
);

export const orderItems = pgTable(
  "order_items",
  {
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    dishId: text("dish_id")
      .notNull()
      .references(() => dishes.id, { onDelete: "restrict" }),
    /** Snapshot at order time. */
    name: text("name").notNull(),
    unitPrice: integer("unit_price").notNull(),
    qty: integer("qty").notNull(),
  },
  (t) => [
    primaryKey({ name: "order_items_pk", columns: [t.orderId, t.dishId] }),
    check("order_items_qty_range", sql`${t.qty} BETWEEN 1 AND 20`),
    check("order_items_unit_price_positive", sql`${t.unitPrice} > 0`),
  ],
);

export const confirmations = pgTable(
  "confirmations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    cartHash: text("cart_hash").notNull(),
    /** carts.version when the preview was made. */
    cartVersion: integer("cart_version").notNull().default(0),
    total: integer("total").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("confirmations_user_id_idx").on(t.userId)],
);

export const toolCalls = pgTable(
  "tool_calls",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tool: text("tool").notNull(),
    args: jsonb("args").notNull(),
    resultCode: text("result_code").notNull(),
    durationMs: integer("duration_ms").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("tool_calls_user_id_created_at_idx").on(t.userId, t.createdAt)],
);

/**
 * One row per Genie chat turn (the web reserves it before calling the model). Counts drive the per-user limit
 * and the daily cap; the usage columns are filled in after the turn (tokens and estimated cost, for M11).
 */
export const genieTurns = pgTable(
  "genie_turns",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
    model: text("model"),
    inputTokens: integer("input_tokens"),
    cachedInputTokens: integer("cached_input_tokens"),
    outputTokens: integer("output_tokens"),
    costUsd: doublePrecision("cost_usd"),
    toolCalls: integer("tool_calls"),
    latencyMs: integer("latency_ms"),
    errorCode: text("error_code"),
  },
  (t) => [
    index("genie_turns_user_id_created_at_idx").on(t.userId, t.createdAt),
    index("genie_turns_created_at_idx").on(t.createdAt),
  ],
);
