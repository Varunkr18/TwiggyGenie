import type { ErrorCode } from "@twiggy/shared";
import type { Response } from "express";
import type { Violation } from "../guardrails/index.js";

export type { ErrorCode };

/** HTTP status per error code (docs/PLAN.md section 10). Rule and confirmation codes are 409. */
const STATUS: Partial<Record<ErrorCode, number>> = {
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  INVALID_CREDENTIALS: 401,
  VALIDATION_ERROR: 400,
  INVALID_QUANTITY: 400,
  RESTAURANT_NOT_FOUND: 404,
  DISH_NOT_FOUND: 404,
  ORDER_NOT_FOUND: 404,
  NOT_FOUND: 404,
  RATE_LIMITED: 429,
  INTERNAL_ERROR: 500,
};
export const statusFor = (code: ErrorCode) => STATUS[code] ?? 409;

/** An error with a safe {code, message} for the client. The message says what to do next. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }

  /** An error with the standard status for its code. */
  static of(code: ErrorCode, message: string): ApiError {
    return new ApiError(statusFor(code), code, message);
  }

  static fromViolation(v: Violation): ApiError {
    return ApiError.of(v.code, v.message);
  }
}

/** Throws a guardrail violation as an ApiError. */
export function fail(v: Violation): never {
  throw ApiError.fromViolation(v);
}

export function sendError(
  res: Response,
  status: number,
  code: ErrorCode,
  message: string,
): void {
  res.status(status).json({ code, message });
}

/** A dropped database connection: INTERNAL_ERROR with HTTP 503. Nothing was changed; the same call can be retried. */
export const DB_UNAVAILABLE_MESSAGE =
  "The database connection dropped. Try again in a moment; the next request reconnects.";

export const validationError =(problem: string) =>
  new ApiError(
    400,
    "VALIDATION_ERROR",
    `${problem} Fix the request and try again.`,
  );
