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
  return violation(
    r.highValue
      ? "HIGH_VALUE_NEEDS_USER_CONFIRMATION"
      : "OVER_BUDGET_NEEDS_USER_CONFIRMATION",
    reconfirmInstruction(total, budget),
  );
}

export const PREVIEW_INSTRUCTION =
  "Show this summary to the user and ask for an explicit yes before calling place_order.";

/** Why a second yes is needed (with the amounts), and exactly how to retry. */
export function reconfirmInstruction(total: number, budget: number): string {
  const r = reconfirmation(total, budget);
  const reasons = [
    ...(r.highValue ? [`above ₹${HIGH_VALUE_THRESHOLD}`] : []),
    ...(r.overBudget ? [`over the user's budget of ₹${budget}`] : []),
  ];
  return (
    `The total ₹${total} is ${reasons.join(" and ")}. Tell the user, ask again and get a second explicit yes, ` +
    "then call place_order with the same confirmation_id and user_reconfirmed=true."
  );
}
