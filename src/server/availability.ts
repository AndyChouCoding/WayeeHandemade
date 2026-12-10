import { and, asc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { addDays, daysBetween, formatLocalDateTime, fromZoned } from '../shared/time.ts';
import { ACTIVE_STATUSES } from './bookings.ts';
import { availableSlots, workingTime, type Span, type StaffSchedule } from './availability-engine.ts';
import { bookings, scheduleExceptions, services, staff, staffServices, workingHours } from './db/schema.ts';
import type { Tx } from './db/client.ts';
import { badRequest, notFound } from './errors.ts';
import { LocalDate } from './schedules.ts';
import { getSettings } from './studio.ts';

export const MAX_AVAILABILITY_DAYS = 31;
export const AvailabilityQuery = z.object({ serviceId: z.uuid(), from: LocalDate, to: LocalDate, staffId: z.uuid().optional() });
export const WorkingTimeQuery = z.object({ from: LocalDate, to: LocalDate, staffId: z.uuid().optional() });

export type SlotDto = { staffId: string; start: Date; end: Date; startLocal: string };
export type AvailabilityDto = { timezone: string; slots: SlotDto[] };

const checkRange = (from: string, to: string) => {
  if (daysBetween(from, to) < 0 || daysBetween(from, to) > MAX_AVAILABILITY_DAYS) {
    throw badRequest(`to must be on or after from, at most ${MAX_AVAILABILITY_DAYS} days later`);
  }
};

/** Bookable starts for a service on local dates `from`…`to`, among the active staff who provide it. */
export async function availability(tx: Tx, { serviceId, from, to, staffId }: z.infer<typeof AvailabilityQuery>, now = new Date()): Promise<AvailabilityDto> {
  checkRange(from, to);
  const settings = await getSettings(tx);
  const [service] = await tx.select().from(services).where(eq(services.id, serviceId));
  if (!service) throw notFound('Service not found');
  if (!service.active) return { timezone: settings.timezone, slots: [] };
  const people = await tx.select({ id: staff.id }).from(staff)
    .innerJoin(staffServices, eq(staffServices.staffId, staff.id))
    .where(and(eq(staff.active, true), eq(staffServices.serviceId, serviceId), staffId ? eq(staff.id, staffId) : undefined))
    .orderBy(asc(staff.sortOrder), asc(staff.createdAt));
  if (people.length === 0) return { timezone: settings.timezone, slots: [] };
  const schedules = await loadSchedules(tx, people.map((p) => p.id), from, to, settings.timezone);
  const slots = availableSlots({ rules: settings, service, staff: schedules, from, to, now });
  return { timezone: settings.timezone, slots: slots.map((s) => ({ ...s, startLocal: formatLocalDateTime(s.start, settings.timezone) })) };
}

/** Working time of the active staff on local dates `from`…`to` (bookings not subtracted). */
export async function workingTimeOf(tx: Tx, { from, to, staffId }: z.infer<typeof WorkingTimeQuery>) {
  checkRange(from, to);
  const { timezone } = await getSettings(tx);
  const people = await tx.select({ id: staff.id }).from(staff)
    .where(and(eq(staff.active, true), staffId ? eq(staff.id, staffId) : undefined))
    .orderBy(asc(staff.sortOrder), asc(staff.createdAt));
  const schedules = await loadSchedules(tx, people.map((p) => p.id), from, to, timezone);
  return {
    timezone,
    staff: schedules.map((s) => ({ staffId: s.staffId, spans: workingTime(s, from, to, timezone).map((w) => ({ start: new Date(w.start), end: new Date(w.end) })) })),
  };
}

async function loadSchedules(tx: Tx, ids: string[], from: string, to: string, timezone: string): Promise<StaffSchedule[]> {
  if (ids.length === 0) return [];
  // A day of margin on both sides covers anything that reaches into the range.
  const window = `[${fromZoned(addDays(from, -1), 0, timezone).toISOString()},${fromZoned(addDays(to, 2), 0, timezone).toISOString()})`;
  const hours = await tx.select().from(workingHours).where(inArray(workingHours.staffId, ids));
  const exceptions = await tx.select().from(scheduleExceptions).where(and(
    or(inArray(scheduleExceptions.staffId, ids), isNull(scheduleExceptions.staffId)),
    sql`${scheduleExceptions.period} && ${window}::tstzrange`,
  ));
  const rows = await tx.select({ staffId: bookings.staffId, blocked: bookings.blockedPeriod }).from(bookings).where(and(
    inArray(bookings.staffId, ids), inArray(bookings.status, [...ACTIVE_STATUSES]), sql`${bookings.blockedPeriod} && ${window}::tstzrange`,
  ));
  const span = (p: { start: Date; end: Date }): Span => ({ start: p.start.getTime(), end: p.end.getTime() });
  return ids.map((id) => ({
    staffId: id,
    hours: hours.filter((h) => h.staffId === id),
    extra: exceptions.filter((e) => e.staffId === id && e.kind === 'extra').map((e) => span(e.period)),
    off: exceptions.filter((e) => (e.staffId === id || e.staffId === null) && e.kind === 'off').map((e) => span(e.period)),
    busy: rows.filter((r) => r.staffId === id).map((r) => span(r.blocked)),
  }));
}
