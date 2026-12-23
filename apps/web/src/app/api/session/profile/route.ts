import { NextResponse, type NextRequest } from "next/server";
import { callApi } from "@/lib/server/api";
import { apiErrorResponse, badBody, jsonBody } from "@/lib/server/respond";
import { clearSession, sessionToken } from "@/lib/server/session";

const EDITABLE = ["city", "diet", "allergens", "budget", "address_text"];

const NO_SESSION = () =>
  NextResponse.json(
    { code: "UNAUTHORIZED", message: "Your session has ended. Log in again." },
    { status: 401 },
  );

/** PUT /api/session/profile: a partial update. Only the fields sent change. */
export async function PUT(req: NextRequest) {
  const token = await sessionToken();
  if (!token) return NO_SESSION();
  const body = await jsonBody(req);
  if (!body) return badBody();
  const patch = Object.fromEntries(
    EDITABLE.filter((f) => f in body).map((f) => [f, body[f]]),
  );
  const res = await callApi("/api/me/profile", {
    method: "PUT",
    body: patch,
    token,
  });
  if (res.status === 401) {
    await clearSession();
    return NO_SESSION();
  }
  if (!res.ok) return apiErrorResponse(res);
  return NextResponse.json(res.body);
}
