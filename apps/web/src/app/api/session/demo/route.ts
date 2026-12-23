import { NextResponse } from "next/server";
import { callApi } from "@/lib/server/api";
import { apiErrorResponse } from "@/lib/server/respond";
import { setSession } from "@/lib/server/session";
import { DEMO_PROFILE } from "@/lib/profile";

/** POST /api/session/demo: a new guest account (via the API's eval-token path) and a session for it. */
export async function POST() {
  const res = await callApi<{ token?: string }>("/api/eval/token", {
    method: "POST",
    body: DEMO_PROFILE,
  });
  if (!res.ok || !res.body.token) return apiErrorResponse(res);
  await setSession(res.body.token);
  return NextResponse.json({ ok: true }, { status: 201 });
}
