// GET /api/menu/:id: a restaurant's menu for the signed-in user (allowed_for_you and blocked_reason per dish).
// The cart's "Safety checks" card reads it. BFF: the token stays on the server.
import type { MenuOutput } from "@twiggy/shared";
import { NextResponse } from "next/server";
import { callApi } from "@/lib/server/api";
import { apiErrorResponse } from "@/lib/server/respond";
import { sessionToken } from "@/lib/server/session";

export async function GET(_req: Request, ctx: RouteContext<"/api/menu/[id]">) {
  const { id } = await ctx.params;
  if (!/^R\d{3}$/.test(id))
    return NextResponse.json(
      { code: "RESTAURANT_NOT_FOUND", message: "There is no such restaurant. Pick one from the list." },
      { status: 404 },
    );
  const token = await sessionToken();
  if (!token)
    return NextResponse.json(
      { code: "UNAUTHORIZED", message: "Your session ended. Log in again to see the menu." },
      { status: 401 },
    );
  const res = await callApi<MenuOutput>(`/api/restaurants/${id}/menu`, { token });
  if (!res.ok) return apiErrorResponse(res);
  return NextResponse.json(res.body, { headers: { "Cache-Control": "private, max-age=60" } });
}
