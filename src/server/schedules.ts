import { and, asc, eq, isNull, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { addDays, daysBetween, formatLocalDateTime, formatMinutesOfDay, fromZoned, isLocalDate, parseLocalDateTime, parseMinutesOfDay } from '../shared/time.ts';
import { audit, type Ctx } from './audit.ts';
import { scheduleExceptions, staff, workingHours, type ScheduleException } from './db/schema.ts';
import type { Tx } from './db/client.ts';
import { badRequest, notFound } from './errors.ts';
import { getSettings } from './studio.ts';

const MAX_EXCEPTION_DAYS = 366;
export const LocalDate = z.string().refine(isLocalDate, 'must be a date YYYY-MM-DD');
export const LocalDateTime = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, 'must be YYYY-MM-DDTHH:MM');
const TimeOfDay = z.string().refine((v) => parseMinutesOfDay(v) !== null, 'must be HH:MM between 00:00 and 24:00');

export const SetWorkingHours = z.strictObject({
  hours: z.array(z.strictObject({ weekday: z.int().min(0).max(6), start: TimeOfDay, end: TimeOfDay })).max(70),
});
export const ListExceptions = z.object({ from: LocalDate, to: LocalDate, staffId: z.uuid().optional() });
export const CreateException = z.strictObject({
  staffId: z.uuid().nullable().optional(),
  kind: z.enum(['off', 'extra']),
  start: LocalDateTime,
  end: LocalDateTime,
  note: z.string().max(500).optional(),
});

export type WorkingHoursEntry = { weekday: number; start: string; end: string };
export type ScheduleExceptionDto = {
  id: string; staffId: string | null; kind: 'off' | 'extra'; start: Date; end: Date;
  startLocal: string; endLocal: string; note: string; createdAt: Date;
};

async function findStaff(tx: Tx, id: string, forUpdate = false) {
  const query = tx.select({ id: staff.id, displayName: staff.displayName }).from(staff).where(eq(staff.id, id));
  const [row] = forUpdate ? await query.for('update') : await query;
  if (!row) throw notFound('Staff not found');
  return row;
}

async function hoursOf(tx: Tx, staffId: string): Promise<WorkingHoursEntry[]> {
  const rows = await tx.select().from(workingHours).where(eq(workingHours.staffId, staffId)).orderBy(asc(workingHours.weekday), asc(workingHours.startMinute));
  return rows.map((h) => ({ weekday: h.weekday, start: formatMinutesOfDay(h.startMinute), end: formatMinutesOfDay(h.endMinute) }));
}

export async function getWorkingHours(tx: Tx, staffId: string): Promise<{ hours: WorkingHoursEntry[] }> {
  await findStaff(tx, staffId);
  return { hours: await hoursOf(tx, staffId) };
}

/** Replaces the person's whole week. Overlapping intervals on one day are a 400. */
export async function setWorkingHours(ctx: Ctx, staffId: string, { hours }: z.infer<typeof SetWorkingHours>): Promise<{ hours: WorkingHoursEntry[] }> {
  const person = await findStaff(ctx.tx, staffId, true);
  const intervals = hours
    .map((h) => ({ weekday: h.weekday, startMinute: parseMinutesOfDay(h.start)!, endMinute: parseMinutesOfDay(h.end)! }))
    .sort((a, b) => a.weekday - b.weekday || a.startMinute - b.startMinute);
  for (const [i, h] of intervals.entries()) {
    if (h.startMinute >= h.endMinute) throw badRequest('Each interval must end after it starts');
    const next = intervals[i + 1];
    if (next && next.weekday === h.weekday && next.startMinute < h.endMinute) throw badRequest('Intervals on the same day may not overlap');
  }
  const before = await hoursOf(ctx.tx, staffId);
  await ctx.tx.delete(workingHours).where(eq(workingHours.staffId, staffId));
  if (intervals.length) await ctx.tx.insert(workingHours).values(intervals.map((h) => ({ ...h, staffId })));
  const after = await hoursOf(ctx.tx, staffId);
  const summary = (list: WorkingHoursEntry[]) => list.map((h) => `${h.weekday} ${h.start}-${h.end}`);
  await audit(ctx, 'schedule.hours_changed', { type: 'staff', id: staffId }, { displayName: person.displayName, from: summary(before), to: summary(after) });
  return { hours: after };
}

function toDto(row: ScheduleException, timezone: string): ScheduleExceptionDto {
  return {
    id: row.id, staffId: row.staffId, kind: row.kind, start: row.period.start, end: row.period.end,
    startLocal: formatLocalDateTime(row.period.start, timezone), endLocal: formatLocalDateTime(row.period.end, timezone),
    note: row.note, createdAt: row.createdAt,
  };
}

/** Exceptions overlapping the local dates `from`…`to` (inclusive), by start. */
export async function listExceptions(tx: Tx, { from, to, staffId }: z.infer<typeof ListExceptions>): Promise<ScheduleExceptionDto[]> {
  if (daysBetween(from, to) < 0 || daysBetween(from, to) > MAX_EXCEPTION_DAYS) {
    throw badRequest(`to must be on or after from, at most ${MAX_EXCEPTION_DAYS} days later`);
  }
  const { timezone } = await getSettings(tx);
  const range = `[${fromZoned(from, 0, timezone).toISOString()},${fromZoned(addDays(to, 1), 0, timezone).toISOString()})`;
  const rows = await tx.select().from(scheduleExceptions).where(and(
    sql`${scheduleExceptions.period} && ${range}::tstzrange`,
    staffId ? or(eq(scheduleExceptions.staffId, staffId), isNull(scheduleExceptions.staffId)) : undefined,
  )).orderBy(asc(sql`lower(${scheduleExceptions.period})`));
  return rows.map((row) => toDto(row, timezone));
}

export async function createException(ctx: Ctx, input: z.infer<typeof CreateException>): Promise<ScheduleExceptionDto> {
  const staffId = input.staffId ?? null;
  if (staffId === null && input.kind !== 'off') throw badRequest('A studio-wide exception can only be a closure (off)');
  const person = staffId ? await findStaff(ctx.tx, staffId) : null;
  const { timezone } = await getSettings(ctx.tx);
  const start = parseLocalDateTime(input.start, timezone);
  const end = parseLocalDateTime(input.end, timezone);
  if (!start || !end) throw badRequest('start and end must be real dates and times');
  if (end <= start) throw badRequest('end must be after start');
  if (end.getTime() - start.getTime() > MAX_EXCEPTION_DAYS * 86_400_000) throw badRequest(`An exception lasts at most ${MAX_EXCEPTION_DAYS} days`);
  const [row] = await ctx.tx.insert(scheduleExceptions).values({ staffId, kind: input.kind, period: { start, end }, note: input.note?.trim() ?? '' }).returning();
  const dto = toDto(row!, timezone);
  await audit(ctx, 'schedule.exception_added', { type: 'schedule_exception', id: dto.id }, {
    staffId, displayName: person?.displayName ?? null, kind: dto.kind, start: dto.startLocal, end: dto.endLocal,
  });
  return dto;
}

export async function removeException(ctx: Ctx, id: string): Promise<void> {
  const [row] = await ctx.tx.delete(scheduleExceptions).where(eq(scheduleExceptions.id, id)).returning();
  if (!row) throw notFound('Schedule exception not found');
  const { timezone } = await getSettings(ctx.tx);
  const dto = toDto(row, timezone);
  await audit(ctx, 'schedule.exception_removed', { type: 'schedule_exception', id }, { staffId: dto.staffId, kind: dto.kind, start: dto.startLocal, end: dto.endLocal });
}
