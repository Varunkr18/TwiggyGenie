import { NextResponse, type NextRequest } from "next/server";

/** Optimistic check only: pages re-check the session with the API (requireSession). */
export function proxy(req: NextRequest) {
  if (!req.cookies.get("twiggy_session")?.value)
    return NextResponse.redirect(new URL("/login", req.url));
  return NextResponse.next();
}

export const config = {
  matcher: ["/chat/:path*", "/profile/:path*", "/restaurants/:path*", "/orders/:path*"],
};
