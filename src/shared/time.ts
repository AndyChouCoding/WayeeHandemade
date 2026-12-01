/**
 * Wall-clock time in the studio's IANA time zone ↔ UTC instants, using only Intl.
 * Working hours are stored as local minutes; bookings and exceptions as UTC instants.
 */

/** A calendar date, `YYYY-MM-DD`. */
export type LocalDate = string;

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;
const HHMM = /^(\d{2}):(\d{2})$/;

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      weekday: 'short',
    });
    formatters.set(timeZone, f);
  }
  return f;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export interface ZonedParts {
  date: LocalDate;
  /** Minutes since local midnight, 0–1439. */
  minutes: number;
  /** 0 = Sunday … 6 = Saturday, like Date#getDay. */
  weekday: number;
}

/** The local date, time and weekday of an instant in a time zone. */
export function toZoned(instant: Date, timeZone: string): ZonedParts {
  const parts = Object.fromEntries(formatter(timeZone).formatToParts(instant).map((p) => [p.type, p.value]));
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
    weekday: WEEKDAYS.indexOf(parts.weekday!),
  };
}

/** Offset of the time zone from UTC at an instant, in minutes (Asia/Taipei: +480). */
export function offsetMinutes(instant: Date, timeZone: string): number {
  const parts = Object.fromEntries(formatter(timeZone).formatToParts(instant).map((p) => [p.type, p.value]));
  const asUtc = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second));
  return Math.round((asUtc - Math.floor(instant.getTime() / 1000) * 1000) / 60_000);
}

/**
 * The instant at which a time zone's clocks show `date` + `minutes` (minutes may be 1440 for the
 * end of the day). A time skipped by a daylight saving jump moves forward by the jump (02:30 on a
 * spring-forward night becomes 03:30); a time that happens twice resolves to the first one.
 */
export function fromZoned(date: LocalDate, minutes: number, timeZone: string): Date {
  const m = DATE.exec(date);
  if (!m) throw new RangeError(`invalid date: ${date}`);
  const wall = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) + minutes * 60_000;
  // The offset just before and after the wall time; equal unless a transition is near.
  const before = offsetMinutes(new Date(wall - 24 * 3_600_000), timeZone);
  const after = offsetMinutes(new Date(wall + 24 * 3_600_000), timeZone);
  // Earlier occurrence for repeated times; for skipped times the "before" offset lands after the gap.
  for (const offset of before === after ? [before] : [before, after]) {
    const candidate = new Date(wall - offset * 60_000);
    if (offsetMinutes(candidate, timeZone) === offset) return candidate;
  }
  return new Date(wall - before * 60_000);
}

/** `YYYY-MM-DDTHH:MM` in a time zone → instant. */
export function parseLocalDateTime(value: string, timeZone: string): Date | null {
  const m = DATE_TIME.exec(value);
  if (!m || !isLocalDate(`${m[1]}-${m[2]}-${m[3]}`) || Number(m[4]) > 23 || Number(m[5]) > 59) return null;
  return fromZoned(`${m[1]}-${m[2]}-${m[3]}`, Number(m[4]) * 60 + Number(m[5]), timeZone);
}

/** Instant → `YYYY-MM-DDTHH:MM` in a time zone. */
export function formatLocalDateTime(instant: Date, timeZone: string): string {
  const { date, minutes } = toZoned(instant, timeZone);
  return `${date}T${formatMinutesOfDay(minutes)}`;
}

/** Whether a string is a real calendar date `YYYY-MM-DD`. */
export function isLocalDate(value: unknown): value is LocalDate {
  if (typeof value !== 'string') return false;
  const m = DATE.exec(value);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
}

/** Calendar arithmetic on dates (no time zone involved). */
export function addDays(date: LocalDate, days: number): LocalDate {
  const m = DATE.exec(date)!;
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + days)).toISOString().slice(0, 10);
}

/** 0 = Sunday … 6 = Saturday. */
export function weekdayOf(date: LocalDate): number {
  const m = DATE.exec(date)!;
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).getUTCDay();
}

/** Whole days from `from` to `to` (negative when `to` is earlier). */
export function daysBetween(from: LocalDate, to: LocalDate): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** "09:30" → 570; "24:00" → 1440. Null when not a time of day. */
export function parseMinutesOfDay(value: string): number | null {
  const m = HHMM.exec(value);
  if (!m) return null;
  const minutes = Number(m[1]) * 60 + Number(m[2]);
  return Number(m[2]) < 60 && minutes <= 1440 ? minutes : null;
}

/** 570 → "09:30"; 1440 → "24:00". */
export function formatMinutesOfDay(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}
