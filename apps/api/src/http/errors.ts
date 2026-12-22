import type { Response } from "express";

/** Error codes from docs/PLAN.md section 10. */
export type ErrorCode =
  | "UNAUTHORIZED"
  | "VALIDATION_ERROR"
  | "EMAIL_TAKEN"
  | "INVALID_CREDENTIALS"
  | "RATE_LIMITED"
  | "NOT_FOUND"
  | "INTERNAL_ERROR";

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
}

export function sendError(
  res: Response,
  status: number,
  code: ErrorCode,
  message: string,
): void {
  res.status(status).json({ code, message });
}

export const validationError = (problem: string) =>
  new ApiError(
    400,
    "VALIDATION_ERROR",
    `${problem} Fix the request and try again.`,
  );
