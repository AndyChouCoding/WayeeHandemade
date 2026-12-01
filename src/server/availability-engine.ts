import { addDays, daysBetween, fromZoned, toZoned, weekdayOf, type LocalDate } from '../shared/time.ts';

/*
 * Availability: which start times a service can be booked at, per staff member. Pure, so it can be
 * tested without a database (engine.test.ts).
 *
 *   working time = weekly hours (local wall clock, per date) ∪ extra hours − time off − closures
 *   a start s is offered when
 *     - [s, s + duration) lies inside one stretch of working time,
 *     - [s − buffer before, s + duration + buffer after) overlaps no busy period (other bookings' blocked time),
 *     - s ≥ now + minimum lead time, and its local date is at most maxAdvanceDays after today,
 *     - s is on the slot grid: local minutes since midnight divisible by the slot interval.
 * Buffers may extend past the working hours (cleaning after the last appointment is fine); they only
 * keep other bookings away.
 */

/** Milliseconds since the epoch, half-open [start, end). */
export interface Span {
  start: number;
  end: number;
}

export interface Rules {
  timezone: string;
  slotIntervalMinutes: number;
  minLeadMinutes: number;
  maxAdvanceDays: number;
}

export interface ServiceTiming {
  durationMin: number;
  bufferBeforeMin: number;
  bufferAfterMin: number;
}

export interface StaffSchedule {
  staffId: string;
  /** Weekly hours: weekday 0 = Sunday, minutes of the local day. */
  hours: { weekday: number; startMinute: number; endMinute: number }[];
  /** The person's extra hours. */
  extra: Span[];
  /** The person's time off and the tenant-wide closures. */
  off: Span[];
  /** Blocked periods of the person's existing bookings. */
  busy: Span[];
}

export interface Slot {
  staffId: string;
  start: Date;
  end: Date;
}

const MINUTE = 60_000;

/** Sorts and merges overlapping or touching spans. */
export function union(spans: Span[]): Span[] {
  const sorted = spans.filter((s) => s.end > s.start).sort((a, b) => a.start - b.start);
  const merged: Span[] = [];
  for (const s of sorted) {
    const last = merged.at(-1);
    if (last && s.start <= last.end) last.end = Math.max(last.end, s.end);
    else merged.push({ ...s });
  }
  return merged;
}

/** `spans` minus every span in `remove`. */
export function subtract(spans: Span[], remove: Span[]): Span[] {
  let result = union(spans);
  for (const r of union(remove)) {
    result = result.flatMap((s) => {
      if (r.end <= s.start || r.start >= s.end) return [s];
      const parts: Span[] = [];
      if (r.start > s.start) parts.push({ start: s.start, end: r.start });
      if (r.end < s.end) parts.push({ start: r.end, end: s.end });
      return parts;
    });
  }
  return result;
}

/** Working time of one person on the local dates `from`…`to`. */
export function workingTime(schedule: StaffSchedule, from: LocalDate, to: LocalDate, timezone: string): Span[] {
  const spans: Span[] = [...schedule.extra];
  for (let date = from; daysBetween(date, to) >= 0; date = addDays(date, 1)) {
    const weekday = weekdayOf(date);
    for (const h of schedule.hours) {
      if (h.weekday !== weekday) continue;
      spans.push({ start: fromZoned(date, h.startMinute, timezone).getTime(), end: fromZoned(date, h.endMinute, timezone).getTime() });
    }
  }
  return subtract(spans, schedule.off);
}

/**
 * Bookable starts for a service on the local dates `from`…`to`, for each person, sorted by start
 * (then by the order of `staff`).
 */
export function availableSlots(input: {
  rules: Rules;
  service: ServiceTiming;
  staff: StaffSchedule[];
  from: LocalDate;
  to: LocalDate;
  now: Date;
}): Slot[] {
  const { rules, service, now } = input;
  const today = toZoned(now, rules.timezone).date;
  const lastDate = addDays(today, rules.maxAdvanceDays);
  const from = daysBetween(today, input.from) < 0 ? today : input.from;
  const to = daysBetween(input.to, lastDate) < 0 ? lastDate : input.to;
  if (daysBetween(from, to) < 0) return [];

  const earliest = now.getTime() + rules.minLeadMinutes * MINUTE;
  const duration = service.durationMin * MINUTE;
  const before = service.bufferBeforeMin * MINUTE;
  const after = service.bufferAfterMin * MINUTE;

  // Grid starts in the tenant's wall clock, deduplicated: a time skipped by a daylight saving jump
  // resolves to a later instant, which may equal the next grid point (or not be on the grid at all).
  const grid: number[] = [];
  for (let date = from; daysBetween(date, to) >= 0; date = addDays(date, 1)) {
    for (let minute = 0; minute < 1440; minute += rules.slotIntervalMinutes) {
      const instant = fromZoned(date, minute, rules.timezone);
      const local = toZoned(instant, rules.timezone);
      if (local.date === date && local.minutes === minute) grid.push(instant.getTime());
    }
  }
  const starts = [...new Set(grid)].sort((a, b) => a - b);

  const found: { slot: Slot; order: number }[] = [];
  for (const [order, person] of input.staff.entries()) {
    const working = workingTime(person, from, to, rules.timezone);
    const busy = union(person.busy);
    for (const start of starts) {
      if (start < earliest) continue;
      const end = start + duration;
      if (!working.some((w) => w.start <= start && end <= w.end)) continue;
      const blockedStart = start - before;
      const blockedEnd = end + after;
      if (busy.some((b) => b.start < blockedEnd && blockedStart < b.end)) continue;
      found.push({ slot: { staffId: person.staffId, start: new Date(start), end: new Date(end) }, order });
    }
  }
  return found.sort((a, b) => a.slot.start.getTime() - b.slot.start.getTime() || a.order - b.order).map((f) => f.slot);
}
