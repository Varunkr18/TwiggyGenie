// Commerce services: load data, ask the guardrails, write. REST routes (and MCP tools in M5) call these.
import type {
  AddToCartInput,
  OrderDetail,
  PlaceOrderInput,
  SearchInput,
} from "@twiggy/shared";
import type { AuthUser } from "../users/service.js";
import { addToCart, clearCart, viewCart } from "./cart.js";
import { getMenu, searchRestaurants } from "./catalog.js";
import type { CommerceDeps } from "./context.js";
import { type OrderStreamIO, streamOrder } from "./order-stream.js";
import { findUsual } from "./usual.js";
import {
  cancelOrder,
  listOrders,
  placeOrder,
  previewOrder,
  trackOrder,
} from "./orders.js";

export type { CommerceDeps };

export function createCommerce(deps: CommerceDeps) {
  return {
    search: (user: AuthUser, input: SearchInput) =>
      searchRestaurants(deps, user, input),
    menu: (user: AuthUser, restaurantId: string) =>
      getMenu(deps, user, restaurantId),
    viewCart: (user: AuthUser) => viewCart(deps, user),
    addToCart: (user: AuthUser, input: AddToCartInput) =>
      addToCart(deps, user, input),
    clearCart: (user: AuthUser) => clearCart(deps, user),
    preview: (user: AuthUser) => previewOrder(deps, user),
    place: (user: AuthUser, input: PlaceOrderInput) =>
      placeOrder(deps, user, input),
    track: (user: AuthUser, orderId?: string) =>
      trackOrder(deps, user, orderId),
    cancel: (user: AuthUser, orderId: string) =>
      cancelOrder(deps, user, orderId),
    listOrders: (user: AuthUser) => listOrders(deps, user),
    streamOrder: (user: AuthUser, orderId: string, first: OrderDetail, io: OrderStreamIO) =>
      streamOrder(deps, user, orderId, first, io),
    usual: (user: AuthUser) => findUsual(deps, user),
  };
}
export type Commerce = ReturnType<typeof createCommerce>;
