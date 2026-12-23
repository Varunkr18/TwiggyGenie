// Confirmation ids for place_order (docs/PLAN.md section 9).
import { type Violation, violation } from "./types.js";

export const CONFIRMATION_TTL_MS = 5 * 60_000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (s: string) => UUID.test(s);

export const confirmationInvalid = () =>
  violation(
    "CONFIRMATION_INVALID",
    "That confirmation_id is not valid for this user. Call preview_order, show the summary to the " +
      "user, and use the new confirmation_id after their explicit yes.",
  );

/**
 * Why a confirmation could not be used. `row` is the user's own confirmation with that id, or null
 * (not found and another user's are the same answer).
 */
export function confirmationViolation(
  row: { usedAt: Date | null; expiresAt: Date } | null,
  now: Date,
): Violation {
  if (!row) return confirmationInvalid();
  if (row.usedAt)
    return violation(
      "CONFIRMATION_USED",
      "That confirmation_id was already used to place an order. Use track_order to see it; to order " +
        "again, call preview_order and get the user's yes.",
    );
  if (row.expiresAt.getTime() <= now.getTime())
    return violation(
      "CONFIRMATION_EXPIRED",
      "That confirmation_id expired (they last 5 minutes). Call preview_order again, show the new " +
        "summary to the user and get their yes.",
    );
  return confirmationInvalid();
}
