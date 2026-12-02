/**
 * Days are UTC calendar dates written YYYY-MM-DD. Everyone on Earth gets the
 * same lineup for the same string, and the lineup changes at 00:00 UTC.
 */

const DAY_MS = 86_400_000;
const DAY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** The UTC calendar date for a timestamp. */
export function utcDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** Strictly validate a YYYY-MM-DD string. Rejects impossible dates like 2026-02-30. */
export function isDay(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const match = DAY_PATTERN.exec(value);
  if (!match) return false;
  const ms = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Number.isFinite(ms) && utcDay(ms) === value;
}

/** Whole days since 1970-01-01. A pure function of the date, so rotations never depend on batch boundaries. */
export function dayNumber(day: string): number {
  if (!isDay(day)) throw new Error(`Not a valid day: ${String(day)}`);
  return Math.round(Date.parse(`${day}T00:00:00Z`) / DAY_MS);
}

export function dayFromNumber(n: number): string {
  return utcDay(n * DAY_MS);
}

export function addDays(day: string, count: number): string {
  return dayFromNumber(dayNumber(day) + count);
}

/** Days from a to b (b - a). */
export function daysBetween(a: string, b: string): number {
  return dayNumber(b) - dayNumber(a);
}

export function dayRange(start: string, count: number): string[] {
  return Array.from({ length: count }, (_, i) => addDays(start, i));
}

/** Milliseconds until the next 00:00 UTC. */
export function msUntilNextDay(nowMs: number): number {
  return (Math.floor(nowMs / DAY_MS) + 1) * DAY_MS - nowMs;
}

const SHORT = new Intl.DateTimeFormat('en-US', {
  timeZone: 'UTC',
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});

const LONG = new Intl.DateTimeFormat('en-US', {
  timeZone: 'UTC',
  weekday: 'long',
  month: 'long',
  day: 'numeric',
});

const COMPACT = new Intl.DateTimeFormat('en-US', {
  timeZone: 'UTC',
  month: 'short',
  day: 'numeric',
});

function asDate(day: string): Date {
  return new Date(dayNumber(day) * DAY_MS);
}

/** "Tue, Dec 1, 2026". Fixed locale so shared results read the same everywhere. */
export function formatDayShort(day: string): string {
  return SHORT.format(asDate(day));
}

/** "Tuesday, December 1" */
export function formatDayLong(day: string): string {
  return LONG.format(asDate(day));
}

/** "Dec 1" */
export function formatDayCompact(day: string): string {
  return COMPACT.format(asDate(day));
}
