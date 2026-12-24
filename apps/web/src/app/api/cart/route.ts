// GET /api/cart: the signed-in user's cart for the chat page's cart panel (BFF; the token stays on the server).
import { NextResponse } from "next/server";
import { callApi } from "@/lib/server/api";
import { apiErrorResponse } from "@/lib/server/respond";
import { sessionToken } from "@/lib/server/session";

export async function GET() {
  const token = await sessionToken();
  if (!token)
    return NextResponse.json(
      { code: "UNAUTHORIZED", message: "Your session ended. Log in again to see your cart." },
      { status: 401 },
    );
  const res = await callApi("/api/cart", { token });
  if (!res.ok) return apiErrorResponse(res);
  return NextResponse.json(res.body, { headers: { "Cache-Control": "no-store" } });
}
