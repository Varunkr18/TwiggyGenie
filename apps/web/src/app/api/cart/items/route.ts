// POST /api/cart/items: the cart steppers and the menu page's Add (BFF; the token stays on the server).
// Body {dish_id, quantity, mode?: "add"|"set", replace_cart?: true}. The API's guardrails decide everything:
// diet, allergens, open restaurant, one restaurant per cart, quantity 0-20. No address is ever sent.
import { type CartView, addToCartInputSchema } from "@twiggy/shared";
import { NextResponse } from "next/server";
import { callApi } from "@/lib/server/api";
import { apiErrorResponse, badBody, jsonBody } from "@/lib/server/respond";
import { sessionToken } from "@/lib/server/session";

export async function POST(req: Request) {
  const token = await sessionToken();
  if (!token)
    return NextResponse.json(
      { code: "UNAUTHORIZED", message: "Your session ended. Log in again to change your cart." },
      { status: 401 },
    );
  const body = await jsonBody(req);
  if (!body) return badBody();
  // Only the four known fields reach the API.
  const parsed = addToCartInputSchema.safeParse({
    dish_id: body.dish_id,
    quantity: body.quantity,
    mode: body.mode,
    replace_cart: body.replace_cart,
  });
  if (!parsed.success)
    return NextResponse.json(
      { code: "VALIDATION_ERROR", message: "Pick a dish and a quantity from 0 to 20." },
      { status: 400 },
    );
  const res = await callApi<CartView>("/api/cart/items", { method: "POST", token, body: parsed.data });
  if (!res.ok) return apiErrorResponse(res);
  return NextResponse.json(res.body, { headers: { "Cache-Control": "no-store" } });
}
