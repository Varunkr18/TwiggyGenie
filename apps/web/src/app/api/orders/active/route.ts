// GET /api/orders/active: the signed-in user's latest order that is still on its way (for the cart panel), or null.
import type { OrderList } from "@twiggy/shared";
import { NextResponse } from "next/server";
import { callApi } from "@/lib/server/api";
import { apiErrorResponse } from "@/lib/server/respond";
import { sessionToken } from "@/lib/server/session";

export async function GET() {
  const token = await sessionToken();
  if (!token)
    return NextResponse.json(
      { code: "UNAUTHORIZED", message: "Your session ended. Log in again to see your orders." },
      { status: 401 },
    );
  const res = await callApi<OrderList>("/api/orders", { token });
  if (!res.ok) return apiErrorResponse(res);
  const order = res.body.orders.find((o) => o.status !== "DELIVERED" && o.status !== "CANCELLED") ?? null;
  return NextResponse.json({ order }, { headers: { "Cache-Control": "no-store" } });
}
