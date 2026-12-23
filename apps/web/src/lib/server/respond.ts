import "server-only";
import { NextResponse } from "next/server";
import type { ApiError, ApiResult } from "./api";

/** Pass an API error to the browser as-is ({code, message}); anything else becomes a generic error. */
export function apiErrorResponse(res: ApiResult): NextResponse {
  const body = res.body as Partial<ApiError> | null;
  const code = typeof body?.code === "string" ? body.code : "INTERNAL_ERROR";
  const message =
    typeof body?.message === "string"
      ? body.message
      : "Something went wrong. Try again in a moment.";
  return NextResponse.json(
    { code, message },
    { status: res.status >= 400 ? res.status : 502 },
  );
}

/** Reads a JSON object body, or null. */
export async function jsonBody(
  req: Request,
): Promise<Record<string, unknown> | null> {
  const body: unknown = await req.json().catch(() => null);
  return typeof body === "object" && body !== null && !Array.isArray(body)
    ? (body as Record<string, unknown>)
    : null;
}

export const badBody = () =>
  NextResponse.json(
    { code: "VALIDATION_ERROR", message: "Send the form as a JSON object." },
    { status: 400 },
  );
