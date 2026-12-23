import { NextResponse, type NextRequest } from "next/server";
import { clearSession } from "@/lib/server/session";

/** POST (the Log out button) → home. GET is used by server pages to drop an expired session → /login. */
export async function POST(req: NextRequest) {
  await clearSession();
  return NextResponse.redirect(new URL("/", req.url), 303);
}

export async function GET(req: NextRequest) {
  await clearSession();
  return NextResponse.redirect(new URL("/login", req.url), 303);
}
