"use client";

// One cart for the whole signed-in app: the sidebar count, the chat's right rail, the menu page's Add buttons and
// the phone cart sheet all read it. Changes go through the REST cart (POST /api/cart/items, BFF), so the API's
// guardrails decide every change exactly as they do for Genie's add_to_cart.
import type { CartView, OrderSummary } from "@twiggy/shared";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";

/** API error codes for a cart change, said for people (the API's own messages are written for agents). */
const PEOPLE: Record<string, string> = {
  ALLERGEN_CONFLICT: "This dish has something you're allergic to, so it can't be added.",
  DIET_CONFLICT: "This dish doesn't fit your diet, so it can't be added.",
  RESTAURANT_CLOSED: "This restaurant is closed right now. Try another one.",
  CITY_MISMATCH: "This restaurant doesn't deliver to your city.",
  MULTI_RESTAURANT_CART: "Your cart has dishes from another restaurant. Start a new cart to add this one.",
  INVALID_QUANTITY: "Pick a quantity from 1 to 20.",
  DISH_NOT_FOUND: "That dish is no longer on the menu.",
  RATE_LIMITED: "That's a lot of changes at once. Wait a moment, then try again.",
  UNAUTHORIZED: "Your session ended. Log in again to change your cart.",
};
export const cartErrorText = (code: string) => PEOPLE[code] ?? "Could not update your cart. Try again in a moment.";

export interface CartChangeError {
  code: string;
  text: string;
  dishId: string;
}

interface CartStore {
  cart: CartView | null;
  loadError: string | null;
  activeOrder: OrderSummary | null;
  count: number;
  /** The dish being changed right now (its buttons show a spinner). */
  pendingDishId: string | null;
  lastError: CartChangeError | null;
  clearError: () => void;
  refresh: () => void;
  /** mode "set" sets the quantity (0 removes); "add" adds to it. replaceCart empties another restaurant's cart. */
  change: (dishId: string, quantity: number, mode?: "add" | "set", replaceCart?: boolean) => Promise<boolean>;
  isSheetOpen: boolean;
  setIsSheetOpen: (isOpen: boolean) => void;
}

const CartContext = createContext<CartStore | null>(null);

export function CartProvider({ children }: { children: ReactNode }) {
  const [cart, setCart] = useState<CartView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeOrder, setActiveOrder] = useState<OrderSummary | null>(null);
  const [version, setVersion] = useState(0);
  const [pendingDishId, setPendingDishId] = useState<string | null>(null);
  const [lastError, setLastError] = useState<CartChangeError | null>(null);
  const [isSheetOpen, setIsSheetOpen] = useState(false);

  useEffect(() => {
    let isCurrent = true;
    fetch("/api/cart", { cache: "no-store" })
      .then(async (res) => {
        const body = (await res.json().catch(() => null)) as (CartView & { message?: string }) | null;
        if (!isCurrent) return;
        if (!res.ok || !body) return setLoadError(body?.message ?? "Could not load your cart.");
        setCart(body);
        setLoadError(null);
      })
      .catch(() => isCurrent && setLoadError("Could not load your cart. Check your connection."));
    fetch("/api/orders/active", { cache: "no-store" })
      .then((res) => (res.ok ? (res.json() as Promise<{ order: OrderSummary | null }>) : null))
      .then((body) => isCurrent && body && setActiveOrder(body.order))
      .catch(() => undefined);
    return () => {
      isCurrent = false;
    };
  }, [version]);

  const refresh = useCallback(() => setVersion((v) => v + 1), []);

  const change = useCallback(
    async (dishId: string, quantity: number, mode: "add" | "set" = "set", replaceCart = false) => {
      setPendingDishId(dishId);
      setLastError(null);
      try {
        const res = await fetch("/api/cart/items", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ dish_id: dishId, quantity, mode, ...(replaceCart ? { replace_cart: true } : {}) }),
        });
        const body = (await res.json().catch(() => null)) as (CartView & { code?: string }) | null;
        if (!res.ok || !body || !Array.isArray(body.items)) {
          const code = body?.code ?? "INTERNAL_ERROR";
          setLastError({ code, text: cartErrorText(code), dishId });
          return false;
        }
        setCart(body);
        return true;
      } catch {
        setLastError({ code: "INTERNAL_ERROR", text: cartErrorText("INTERNAL_ERROR"), dishId });
        return false;
      } finally {
        setPendingDishId(null);
      }
    },
    [],
  );

  const value = useMemo<CartStore>(
    () => ({
      cart,
      loadError,
      activeOrder,
      count: cart?.items.reduce((n, i) => n + i.qty, 0) ?? 0,
      pendingDishId,
      lastError,
      clearError: () => setLastError(null),
      refresh,
      change,
      isSheetOpen,
      setIsSheetOpen,
    }),
    [cart, loadError, activeOrder, pendingDishId, lastError, refresh, change, isSheetOpen],
  );
  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartStore {
  const store = useContext(CartContext);
  if (!store) throw new Error("useCart needs <CartProvider> (it is in AppFrame).");
  return store;
}
