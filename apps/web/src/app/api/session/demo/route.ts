import { NextResponse } from "next/server";
import { callApi } from "@/lib/server/api";
import { apiErrorResponse } from "@/lib/server/respond";
import { setSession } from "@/lib/server/session";
import { DEMO_PROFILE } from "@/lib/profile";

/**
 * POST /api/session/demo: a new guest account and a session for it. The API's /api/demo/guest (web server only,
 * INTERNAL_API_KEY) also gives the guest 3 past delivered orders, so "your usual" shows at once.
 */
export async function POST() {
  const res = await callApi<{ token?: string }>("/api/demo/guest", {
    method: "POST",
    body: DEMO_PROFILE,
    isInternal: true,
  });
  if (!res.ok || !res.body.token) return apiErrorResponse(res);
  await setSession(res.body.token);
  return NextResponse.json({ ok: true }, { status: 201 });
}
