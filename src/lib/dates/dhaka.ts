import { AppHttpError } from "@/lib/http/responses";

const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Parses a strict `YYYY-MM-DD` calendar date string into a UTC-midnight `Date`
 * aligned with PostgreSQL `DATE` storage and `Asia/Dhaka` calendar semantics (`FR-15-06`).
 */
export function parseIsoCalendarDate(raw: string, fieldName = "date"): Date {
  const trimmed = raw.trim();
  const match = ISO_DATE_PATTERN.exec(trimmed);
  if (!match) {
    throw new AppHttpError(400, "INVALID_DATE", `${fieldName} must be formatted as YYYY-MM-DD`);
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = new Date(Date.UTC(year, month - 1, day));

  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    throw new AppHttpError(400, "INVALID_DATE", `${fieldName} is not a valid calendar date`);
  }

  return parsed;
}

export function formatIsoCalendarDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Returns the current calendar date (`YYYY-MM-DD`) in Bangladesh Standard Time (`Asia/Dhaka`, UTC+6).
 */
export function getDhakaTodayDateString(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dhaka",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function shiftCalendarDays(date: Date, deltaDays: number): Date {
  return new Date(date.getTime() + deltaDays * 24 * 60 * 60 * 1000);
}
