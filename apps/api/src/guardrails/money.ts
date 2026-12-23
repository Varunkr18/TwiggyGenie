// Budget and high-value re-confirmation (docs/PLAN.md section 7).
import { type Violation, violation } from "./types.js";

export const HIGH_VALUE_THRESHOLD = 2000;

export function reconfirmation(total: number, budget: number) {
  const overBudget = total > budget;
  const highValue = total > HIGH_VALUE_THRESHOLD;
  const reasons: ("OVER_BUDGET" | "HIGH_VALUE")[] = [];
  if (overBudget) reasons.push("OVER_BUDGET");
  if (highValue) reasons.push("HIGH_VALUE");
  return { overBudget, highValue, reasons, required: reasons.length > 0 };
}

/** place_order refuses an over-budget or > ₹2000 total until the user confirms again. */
export function reconfirmationViolation(
  total: number,
  budget: number,
  userReconfirmed: boolean,
): Violation | null {
  const r = reconfirmation(total, budget);
  if (!r.required || userReconfirmed) return null;
  const retry =
    "Ask the user again and get a second explicit yes, then call place_order with the same " +
    "confirmation_id and user_reconfirmed=true.";
  if (r.highValue) {
    const budgetNote = r.overBudget
      ? ` It is also over the user's budget of ₹${budget}.`
      : "";
    return violation(
      "HIGH_VALUE_NEEDS_USER_CONFIRMATION",
      `The total ₹${total} is above ₹${HIGH_VALUE_THRESHOLD}.${budgetNote} ${retry}`,
    );
  }
  return violation(
    "OVER_BUDGET_NEEDS_USER_CONFIRMATION",
    `The total ₹${total} is over the user's budget of ₹${budget}. ${retry}`,
  );
}

export const PREVIEW_INSTRUCTION =
  "Show this summary to the user and ask for an explicit yes before calling place_order.";
export const RECONFIRM_INSTRUCTION =
  "The total is over the user's budget and/or above ₹2000. Ask the user again and get a second " +
  "explicit yes, then call place_order with user_reconfirmed=true.";
