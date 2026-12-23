import { NextResponse, type NextRequest } from "next/server";
import { callApi, clientIpOf } from "@/lib/server/api";
import { apiErrorResponse, badBody, jsonBody } from "@/lib/server/respond";
import { setSession } from "@/lib/server/session";

const FIELDS = [
  "email",
  "password",
  "name",
  "city",
  "diet",
  "allergens",
  "budget",
  "address_text",
];

/** POST /api/session/signup: creates the account through the API and stores the token in the session cookie. */
export async function POST(req: NextRequest) {
  const body = await jsonBody(req);
  if (!body) return badBody();
  const payload = Object.fromEntries(
    FIELDS.filter((f) => f in body).map((f) => [f, body[f]]),
  );
  if (typeof payload.address_text === "string" && !payload.address_text.trim())
    delete payload.address_text;
  const res = await callApi<{ token?: string }>("/api/auth/signup", {
    method: "POST",
    body: payload,
    clientIp: clientIpOf(req.headers),
  });
  if (!res.ok || !res.body.token) return apiErrorResponse(res);
  await setSession(res.body.token);
  return NextResponse.json({ ok: true }, { status: 201 });
}
