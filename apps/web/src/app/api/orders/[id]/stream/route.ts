// GET /api/orders/:id/stream: live order tracking (G3). Proxies the API's Server-Sent Events with the session's
// token, so the browser's EventSource never sees the token. Each API stream lasts at most ~240 s, then closes;
// EventSource reconnects by itself.
import { NextResponse } from "next/server";
import { apiBaseUrl } from "@/lib/server/api";
import { sessionToken } from "@/lib/server/session";

export const maxDuration = 300;
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const fail = (status: number, code: string, message: string) =>
  NextResponse.json({ code, message }, { status, headers: { "Cache-Control": "no-store" } });

export async function GET(req: Request, ctx: RouteContext<"/api/orders/[id]/stream">) {
  const { id } = await ctx.params;
  if (!UUID.test(id)) return fail(404, "ORDER_NOT_FOUND", "There is no such order. Track an order from the chat.");
  const token = await sessionToken();
  if (!token) return fail(401, "UNAUTHORIZED", "Your session ended. Log in again to track your order.");
  let upstream: Response;
  try {
    upstream = await fetch(`${apiBaseUrl()}/api/orders/${id}/stream`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "text/event-stream" },
      cache: "no-store",
      signal: req.signal,
    });
  } catch {
    return fail(502, "INTERNAL_ERROR", "Tracking is not reachable right now. It retries by itself.");
  }
  if (!upstream.ok || !upstream.body) {
    const body = (await upstream.json().catch(() => null)) as { code?: string; message?: string } | null;
    return fail(upstream.status, body?.code ?? "INTERNAL_ERROR", body?.message ?? "Tracking failed. Try again.");
  }
  return new Response(upstream.body, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}
