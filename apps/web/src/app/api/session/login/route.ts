import { NextResponse, type NextRequest } from "next/server";
import { callApi, clientIpOf } from "@/lib/server/api";
import { apiErrorResponse, badBody, jsonBody } from "@/lib/server/respond";
import { setSession } from "@/lib/server/session";

/** POST /api/session/login: logs in through the API and stores the token in the session cookie. */
export async function POST(req: NextRequest) {
  const body = await jsonBody(req);
  if (!body) return badBody();
  const res = await callApi<{ token?: string }>("/api/auth/login", {
    method: "POST",
    body: { email: body.email, password: body.password },
    clientIp: clientIpOf(req.headers),
  });
  if (res.status === 401)
    return NextResponse.json(
      {
        code: "INVALID_CREDENTIALS",
        message: "Email or password is wrong. Check both and try again.",
      },
      { status: 401 },
    );
  if (!res.ok || !res.body.token) return apiErrorResponse(res);
  await setSession(res.body.token);
  return NextResponse.json({ ok: true });
}
