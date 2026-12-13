/** Date-key helpers. A "day" is a device-local calendar date stored as
 * YYYY-MM-DD (authoritative local DATE, RC-04). Arithmetic uses UTC noon so
 * DST transitions can never shift a key. Entry dates are never reinterpreted
 * when the device travels or its timezone changes. */

export type DateKey = string;

const pad = (n: number) => String(n).padStart(2, "0");

export function dateKey(offsetDays = 0, from = new Date()): DateKey {
  const d = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function todayKey(): DateKey {
  return dateKey(0);
}

export function isDateKey(value: unknown): value is DateKey {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

/** Add whole days to a key (UTC-noon arithmetic, DST-safe). */
export function addDays(key: DateKey, days: number): DateKey {
  const d = new Date(`${key}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Weekday of a key: 0=Sunday .. 6=Saturday (JS getDay convention). */
export function weekdayOf(key: DateKey): number {
  return new Date(`${key}T12:00:00Z`).getUTCDay();
}

/** Whole days from a to b (b - a). */
export function diffDays(a: DateKey, b: DateKey): number {
  const ms =
    new Date(`${b}T12:00:00Z`).getTime() -
    new Date(`${a}T12:00:00Z`).getTime();
  return Math.round(ms / 86400000);
}

/** Inclusive list of keys from start to end (empty if start > end). */
export function dateRange(start: DateKey, end: DateKey): DateKey[] {
  const out: DateKey[] = [];
  for (let k = start; k <= end; k = addDays(k, 1)) out.push(k);
  return out;
}

/** Start of the week containing key, given weekStart weekday (0/1/6). */
export function weekStartOf(key: DateKey, weekStart: number): DateKey {
  const delta = (weekdayOf(key) - weekStart + 7) % 7;
  return addDays(key, -delta);
}

export function deviceTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

export function formatKey(key: DateKey, opts?: Intl.DateTimeFormatOptions): string {
  return new Date(`${key}T12:00:00`).toLocaleDateString(
    undefined,
    opts ?? { weekday: "short", month: "short", day: "numeric" },
  );
}
