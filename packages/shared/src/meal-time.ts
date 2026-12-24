// Time-of-day slots for Genie's suggestion chips, in India time (Asia/Kolkata), whatever the device's time zone.

export const MEAL_SLOTS = ["breakfast", "lunch", "snacks", "dinner", "late_night"] as const;
export type MealSlot = (typeof MEAL_SLOTS)[number];

const kolkataHour = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Kolkata",
  hour: "2-digit",
  hourCycle: "h23",
});

/** The hour (0–23) in Asia/Kolkata. */
export function kolkataHourOf(date: Date): number {
  return Number(kolkataHour.formatToParts(date).find((p) => p.type === "hour")?.value ?? 0);
}

/** Breakfast 6–11, lunch 11–15, snacks 15–19, dinner 19–23, late night 23–6 (start inclusive, end exclusive). */
export function mealSlot(date: Date): MealSlot {
  const h = kolkataHourOf(date);
  if (h >= 6 && h < 11) return "breakfast";
  if (h >= 11 && h < 15) return "lunch";
  if (h >= 15 && h < 19) return "snacks";
  if (h >= 19 && h < 23) return "dinner";
  return "late_night";
}
