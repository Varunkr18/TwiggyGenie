// Opening hours in India time. Information only: night-only places are not blocked (PLAN section 7).

const kolkataClock = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Kolkata",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** Minutes since midnight in Asia/Kolkata. */
export function kolkataMinutes(now: Date): number {
  const parts = kolkataClock.formatToParts(now);
  const get = (t: string) =>
    Number(parts.find((p) => p.type === t)?.value ?? 0);
  return get("hour") * 60 + get("minute");
}

/** Whether "HH:MM-HH:MM" (may cross midnight) contains now, in India time. */
export function isOpenNow(openHours: string, now: Date): boolean {
  const m = /^(\d{2}):(\d{2})-(\d{2}):(\d{2})$/.exec(openHours);
  if (!m) return false;
  const start = Number(m[1]) * 60 + Number(m[2]);
  const end = Number(m[3]) * 60 + Number(m[4]);
  const t = kolkataMinutes(now);
  return start <= end ? t >= start && t < end : t >= start || t < end;
}
