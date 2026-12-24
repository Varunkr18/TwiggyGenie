import { describe, expect, it } from "vitest";
import { kolkataHourOf, mealSlot } from "./meal-time.ts";

/** A UTC Date for this India time on 24 Dec 2026 (IST = UTC+5:30). */
const ist = (hh: number, mm = 0) => new Date(Date.UTC(2026, 11, 24, hh, mm) - 5.5 * 60 * 60_000);

describe("mealSlot (Asia/Kolkata)", () => {
  it.each([
    [5, 59, "late_night"],
    [6, 0, "breakfast"],
    [10, 59, "breakfast"],
    [11, 0, "lunch"],
    [14, 59, "lunch"],
    [15, 0, "snacks"],
    [18, 59, "snacks"],
    [19, 0, "dinner"],
    [22, 59, "dinner"],
    [23, 0, "late_night"],
    [0, 30, "late_night"],
  ] as const)("%i:%i IST → %s", (hh, mm, slot) => {
    expect(mealSlot(ist(hh, mm))).toBe(slot);
  });

  it("uses India time, not the device's: 02:00 UTC is 07:30 IST (breakfast)", () => {
    const d = new Date("2026-12-24T02:00:00Z");
    expect(kolkataHourOf(d)).toBe(7);
    expect(mealSlot(d)).toBe("breakfast");
  });
});
