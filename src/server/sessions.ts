import { randomBytes } from 'node:crypto';
import { and, eq, gt, inArray, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import { classPriceLabel, MAX_PEOPLE, openSlots, peakPeople, type Occupied } from '../shared/classes.ts';
import { addDays, daysBetween, formatLocalDateTime, fromZoned, parseLocalDateTime } from '../shared/time.ts';
import { audit, type Ctx } from './audit.ts';
import { ACTIVE_STATUSES, bookingsOfSession, createSessionBooking, setBookingStatus, type BookingDto } from './bookings.ts';
import { NewCustomer } from './customers.ts';
import { bookings, classSessions, courses, type ClassSession, type Course, type SessionChoice, type SessionKind } from './db/schema.ts';
import type { Tx } from './db/client.ts';
import { badRequest, conflict, notFound } from './errors.ts';
import { linePayConfig } from './payments/config.ts';
import { expireHolds, startPayment } from './payments/service.ts';
import { byId, hashToken, view, type PublicBookingCreated } from './public-booking.ts';
import { LocalDate, LocalDateTime } from './schedules.ts';
import { getSettings } from './studio.ts';

/*
 * Class sessions: several bookings share one session, up to its seats. Seats are the classroom's, so
 * every session running at the same moment draws on the same ones (a studio with 6 seats and two
 * classes at 19:30 seats 6 people in total). Counting and booking happen under one advisory lock.
 */

const MAX_LIST_DAYS = 400;
const lockSeats = (tx: Tx) => tx.execute(sql`SELECT pg_advisory_xact_lock(727274004)`);

const price = { priceAmount: z.int().min(0).max(10_000_000).nullable().default(null), priceText: z.string().max(100).default('') };
export const SessionInput = z.strictObject({
  kind: z.enum(['fixed', 'open', 'market']),
  courseId: z.uuid().nullable().default(null),
  title: z.string().trim().max(100).default(''),
  start: LocalDateTime,
  end: LocalDateTime,
  capacity: z.int().min(1).max(200).nullable().default(null),
  reserved: z.int().min(0).max(200).default(0),
  ...price,
  choices: z.array(z.strictObject({ category: z.string().trim().min(1).max(30), courseIds: z.array(z.uuid()).max(40) })).max(20)
    .refine((c) => new Set(c.map((x) => x.category)).size === c.length, 'must not repeat a category').default([]),
  featured: z.boolean().default(false),
  note: z.string().max(1000).default(''),
});
export const SessionRange = z.object({ from: LocalDate, to: LocalDate });
export const CancelSession = z.strictObject({ reason: z.string().max(500).optional() });
const people = z.int().min(1).max(MAX_PEOPLE);
const pick = { start: z.iso.datetime({ offset: true }).optional(), category: z.string().max(30).optional(), courseId: z.uuid().optional() };
export const BookSession = z.object({
  sessionId: z.uuid(), ...pick, people,
  customer: NewCustomer.extend({ email: z.email().max(254) }),
  lineName: z.string().trim().max(40).default(''),
  note: z.string().max(900).default(''),
});
export const AdminBookSession = z.strictObject({
  ...pick, people: z.int().min(1).max(200), customer: NewCustomer, lineName: z.string().trim().max(40).default(''), note: z.string().max(900).default(''),
  /** The studio may seat more people than the session has room for. */
  allowOverbook: z.boolean().default(false),
});

type Row = { session: ClassSession; course: Course | null };
export type PublicSession = {
  id: string; kind: SessionKind; name: string; date: string; startTime: string;
  /** Open sessions only: a fixed class's end is an estimate and is not shown. */
  endTime: string | null;
  courseSlug: string | null; priceLabel: string | null; featured: boolean;
  state: 'open' | 'full' | 'closed';
  /** Seats left (open sessions: the most in any slot). */
  left: number;
  slots: { start: string; label: string; left: number }[];
  choices: { category: string; works: { id: string; slug: string; name: string; priceLabel: string }[] }[];
};
export type AdminSession = Omit<z.infer<typeof SessionInput>, 'start' | 'end'> & {
  id: string; name: string; start: string; end: string; status: 'scheduled' | 'cancelled'; seats: number; booked: number; courseName: string | null;
};

const nameOf = ({ session, course }: Row) => session.title || course?.name || '手作課';
const priceOf = ({ session, course }: Row) => (session.priceAmount !== null || session.priceText ? session : course ?? { priceAmount: null, priceText: '' });

async function rows(tx: Tx, from: Date, to: Date): Promise<Row[]> {
  return tx.select({ session: classSessions, course: courses }).from(classSessions)
    .leftJoin(courses, eq(courses.id, classSessions.courseId))
    .where(sql`${classSessions.period} && ${`[${from.toISOString()},${to.toISOString()})`}::tstzrange`)
    .orderBy(sql`lower(${classSessions.period})`, classSessions.createdAt);
}

/** Everyone in the classroom between two instants: session bookings, and seats reserved elsewhere. */
async function occupiedBetween(tx: Tx, from: Date, to: Date): Promise<Occupied[]> {
  const range = `[${from.toISOString()},${to.toISOString()})`;
  const booked = await tx.select({ period: bookings.period, people: bookings.people }).from(bookings)
    .where(and(sql`${bookings.sessionId} IS NOT NULL`, inArray(bookings.status, [...ACTIVE_STATUSES]), sql`${bookings.period} && ${range}::tstzrange`));
  const reserved = await tx.select({ period: classSessions.period, people: classSessions.reserved }).from(classSessions)
    .where(and(gt(classSessions.reserved, 0), eq(classSessions.status, 'scheduled'), sql`${classSessions.period} && ${range}::tstzrange`));
  return [...booked, ...reserved].map((o) => ({ ...o.period, people: o.people }));
}

const seatsLeft = (session: ClassSession, capacity: number, occupied: Occupied[], start: Date, end: Date) =>
  Math.max(0, (session.capacity ?? capacity) - peakPeople(occupied, start, end));

async function choicesOf(tx: Tx, sessions: ClassSession[]): Promise<Map<string, Course>> {
  const ids = [...new Set(sessions.flatMap((s) => s.choices.flatMap((c) => c.courseIds)))];
  if (!ids.length) return new Map();
  const found = await tx.select().from(courses).where(and(inArray(courses.id, ids), eq(courses.published, true)));
  return new Map(found.map((c) => [c.id, c]));
}

async function publicView(tx: Tx, list: Row[]): Promise<PublicSession[]> {
  const shown = list.filter((r) => r.session.status === 'scheduled');
  if (!shown.length) return [];
  const { timezone, classCapacity, minLeadMinutes } = await getSettings(tx);
  const from = new Date(Math.min(...shown.map((r) => r.session.period.start.getTime())));
  const to = new Date(Math.max(...shown.map((r) => r.session.period.end.getTime())));
  const [occupied, works] = [await occupiedBetween(tx, from, to), await choicesOf(tx, shown.map((r) => r.session))];
  const earliest = Date.now() + minLeadMinutes * 60_000;
  return shown.map((row) => {
    const { session, course } = row;
    const { start, end } = session.period;
    const slots = session.kind !== 'open' ? [] : openSlots(start, end).filter((s) => s.start.getTime() >= earliest).map((s) => ({
      start: s.start.toISOString(), label: `${formatLocalDateTime(s.start, timezone).slice(11)}–${formatLocalDateTime(s.end, timezone).slice(11)}`,
      left: seatsLeft(session, classCapacity, occupied, s.start, s.end),
    }));
    const left = session.kind === 'open' ? Math.max(0, ...slots.map((s) => s.left)) : session.kind === 'fixed' ? seatsLeft(session, classCapacity, occupied, start, end) : 0;
    const choices = session.choices.map((c) => ({
      category: c.category,
      works: c.courseIds.flatMap((id) => { const w = works.get(id); return w ? [{ id: w.id, slug: w.slug, name: w.name, priceLabel: classPriceLabel(w) }] : []; }),
    }));
    const closed = session.kind === 'open' ? !slots.length || !choices.length : start.getTime() < earliest;
    return {
      id: session.id, kind: session.kind, name: nameOf(row), date: formatLocalDateTime(start, timezone).slice(0, 10), startTime: formatLocalDateTime(start, timezone).slice(11),
      endTime: session.kind === 'fixed' ? null : formatLocalDateTime(end, timezone).slice(11),
      courseSlug: course?.published ? course.slug : null,
      priceLabel: session.kind === 'fixed' ? classPriceLabel(priceOf(row)) : null,
      featured: session.featured, state: closed ? 'closed' : left > 0 ? 'open' : 'full', left, slots, choices,
    };
  });
}

async function range(tx: Tx, from: string, to: string): Promise<[Date, Date]> {
  if (daysBetween(from, to) < 0 || daysBetween(from, to) > MAX_LIST_DAYS) throw badRequest(`to must be on or after from, at most ${MAX_LIST_DAYS} days later`);
  const { timezone } = await getSettings(tx);
  return [fromZoned(from, 0, timezone), fromZoned(addDays(to, 1), 0, timezone)];
}

export async function publicSessions(tx: Tx, { from, to }: z.infer<typeof SessionRange>): Promise<PublicSession[]> {
  await expireHolds(tx);
  return publicView(tx, await rows(tx, ...(await range(tx, from, to))));
}

/** The slot and craft a booking asks for, checked against what the session offers. */
async function resolve(tx: Tx, row: Row, input: { start?: string; category?: string; courseId?: string }) {
  const { session, course } = row;
  if (session.status !== 'scheduled') throw conflict('SESSION_CLOSED', 'This session was cancelled');
  if (session.kind === 'market') throw badRequest('A market day cannot be booked');
  if (session.kind === 'fixed') return { period: session.period, name: nameOf(row), price: priceOf(row) };
  const slot = openSlots(session.period.start, session.period.end).find((s) => s.start.getTime() === Date.parse(input.start ?? ''));
  if (!slot) throw badRequest('Choose one of the offered times');
  const choice = session.choices.find((c) => c.category === input.category);
  if (!choice) throw badRequest('Choose one of the offered crafts');
  const works = await choicesOf(tx, [session]);
  const offered = choice.courseIds.filter((id) => works.has(id));
  if (offered.length ? !input.courseId || !offered.includes(input.courseId) : input.courseId) throw badRequest('Choose one of the offered pieces');
  const work = input.courseId ? works.get(input.courseId)! : undefined;
  return { period: slot, name: `${session.title || course?.name || '手作自由選'}｜${work?.name ?? choice.category}`.slice(0, 200), price: work ?? { priceAmount: null, priceText: '依作品而定' } };
}

async function lockedRow(tx: Tx, id: string): Promise<Row> {
  await lockSeats(tx);
  const [row] = await tx.select({ session: classSessions, course: courses }).from(classSessions).leftJoin(courses, eq(courses.id, classSessions.courseId)).where(eq(classSessions.id, id));
  if (!row) throw notFound('Session not found');
  return row;
}

/** Books seats from the website. 409 SESSION_FULL carries the seats still `left`. */
export async function bookSession(ctx: Ctx, input: z.infer<typeof BookSession>): Promise<PublicBookingCreated & { cookie?: string }> {
  await expireHolds(ctx.tx);
  const row = await lockedRow(ctx.tx, input.sessionId);
  const settings = await getSettings(ctx.tx);
  const chosen = await resolve(ctx.tx, row, input);
  if (chosen.period.start.getTime() < Date.now() + settings.minLeadMinutes * 60_000) throw conflict('SESSION_CLOSED', 'This session can no longer be booked online');
  const left = seatsLeft(row.session, settings.classCapacity, await occupiedBetween(ctx.tx, chosen.period.start, chosen.period.end), chosen.period.start, chosen.period.end);
  if (input.people > left) throw conflict('SESSION_FULL', 'Not enough seats left', { left });
  const amount = (chosen.price.priceAmount ?? 0) * input.people;
  // Free-text prices are settled at the studio; only a known TWD amount can be paid online.
  const pay = amount > 0 && settings.currency === 'TWD' ? linePayConfig() : null;
  const token = randomBytes(32).toString('base64url');
  const { id, manageTokenEmailed } = await createSessionBooking(ctx, {
    sessionId: row.session.id, period: chosen.period, people: input.people, name: chosen.name, priceAmount: amount, priceText: classPriceLabel(chosen.price), currency: settings.currency,
    customer: input.customer, lineName: input.lineName, note: input.note, source: 'public',
    status: pay ? 'awaiting_payment' : settings.requireConfirmation ? 'pending' : 'confirmed', manageTokenHash: hashToken(token), manageToken: token,
  });
  if (pay) {
    const { orderId, paymentUrl, cookie } = await startPayment(ctx, pay, id, token);
    return { booking: await view(ctx.tx, await byId(ctx.tx, id)), manageTokenEmailed: false, payment: { orderId, paymentUrl }, cookie };
  }
  return { booking: await view(ctx.tx, await byId(ctx.tx, id)), manageToken: token, manageTokenEmailed };
}

/* ---------- Admin ---------- */

async function adminView(tx: Tx, list: Row[]): Promise<AdminSession[]> {
  const { timezone, classCapacity } = await getSettings(tx);
  const counts = list.length
    ? await tx.select({ id: bookings.sessionId, n: sql<number>`sum(${bookings.people})::int` }).from(bookings)
      .where(and(inArray(bookings.sessionId, list.map((r) => r.session.id)), ne(bookings.status, 'cancelled'))).groupBy(bookings.sessionId)
    : [];
  return list.map((row) => {
    const { session: s, course } = row;
    return {
      id: s.id, kind: s.kind, courseId: s.courseId, courseName: course?.name ?? null, title: s.title, name: nameOf(row),
      start: formatLocalDateTime(s.period.start, timezone), end: formatLocalDateTime(s.period.end, timezone),
      capacity: s.capacity, seats: s.capacity ?? classCapacity, reserved: s.reserved, booked: counts.find((c) => c.id === s.id)?.n ?? 0,
      priceAmount: s.priceAmount, priceText: s.priceText, choices: s.choices, featured: s.featured, status: s.status, note: s.note,
    };
  });
}

export async function listSessions(tx: Tx, { from, to }: z.infer<typeof SessionRange>): Promise<AdminSession[]> {
  return adminView(tx, await rows(tx, ...(await range(tx, from, to))));
}

async function adminOne(tx: Tx, id: string): Promise<AdminSession> {
  const [row] = await tx.select({ session: classSessions, course: courses }).from(classSessions).leftJoin(courses, eq(courses.id, classSessions.courseId)).where(eq(classSessions.id, id));
  if (!row) throw notFound('Session not found');
  return (await adminView(tx, [row]))[0]!;
}

export async function getSession(tx: Tx, id: string): Promise<AdminSession & { bookings: BookingDto[] }> {
  return { ...(await adminOne(tx, id)), bookings: await bookingsOfSession(tx, id) };
}

async function toValues(tx: Tx, input: z.infer<typeof SessionInput>) {
  const { timezone } = await getSettings(tx);
  const [start, end] = [parseLocalDateTime(input.start, timezone), parseLocalDateTime(input.end, timezone)];
  if (!start || !end || end <= start) throw badRequest('end must be a real time after start');
  if (end.getTime() - start.getTime() > 24 * 3_600_000) throw badRequest('A session lasts at most one day');
  if (!input.courseId && !input.title) throw badRequest('Choose a course or enter a title');
  if (input.kind === 'open' && (!input.choices.length || !openSlots(start, end).length)) throw badRequest('An open session needs at least one craft and 90 minutes');
  const wanted = [...new Set([...(input.courseId ? [input.courseId] : []), ...input.choices.flatMap((c) => c.courseIds)])];
  const known = wanted.length ? await tx.select({ id: courses.id }).from(courses).where(inArray(courses.id, wanted)) : [];
  if (known.length !== wanted.length) throw badRequest('Unknown course');
  const choices: SessionChoice[] = input.kind === 'open' ? input.choices : [];
  const { kind, courseId, title, capacity, reserved, priceAmount, priceText, featured, note } = input;
  return { kind, courseId, title, capacity, reserved, priceAmount, priceText, featured, note, choices, period: { start, end } };
}

export async function createSession(ctx: Ctx, input: z.infer<typeof SessionInput>): Promise<AdminSession> {
  const [row] = await ctx.tx.insert(classSessions).values(await toValues(ctx.tx, input)).returning({ id: classSessions.id });
  const created = await adminOne(ctx.tx, row!.id);
  await audit(ctx, 'session.created', { type: 'session', id: created.id }, { name: created.name, start: created.start });
  return created;
}

const activeBookings = (tx: Tx, id: string) => tx.select({ id: bookings.id }).from(bookings).where(and(eq(bookings.sessionId, id), inArray(bookings.status, [...ACTIVE_STATUSES])));

/** Time and kind are fixed once someone booked: customers were told that time. */
export async function updateSession(ctx: Ctx, id: string, input: z.infer<typeof SessionInput>): Promise<AdminSession> {
  const { session } = await lockedRow(ctx.tx, id);
  if (session.status === 'cancelled') throw conflict('SESSION_CLOSED', 'A cancelled session cannot be changed');
  const values = await toValues(ctx.tx, input);
  const moved = values.kind !== session.kind || values.period.start.getTime() !== session.period.start.getTime() || values.period.end.getTime() !== session.period.end.getTime();
  if (moved && (await activeBookings(ctx.tx, id)).length) throw conflict('SESSION_HAS_BOOKINGS', 'This session has bookings; its time cannot change');
  await ctx.tx.update(classSessions).set(values).where(eq(classSessions.id, id));
  const after = await adminOne(ctx.tx, id);
  await audit(ctx, 'session.updated', { type: 'session', id }, { name: after.name, start: after.start });
  return after;
}

/** Cancels the session and every active booking in it; each customer is emailed. */
export async function cancelSession(ctx: Ctx, id: string, reason?: string): Promise<AdminSession> {
  const { session } = await lockedRow(ctx.tx, id);
  if (session.status === 'scheduled') {
    const active = await activeBookings(ctx.tx, id);
    for (const booking of active) await setBookingStatus(ctx, booking.id, 'cancelled', reason?.trim() || '場次取消');
    await ctx.tx.update(classSessions).set({ status: 'cancelled' }).where(eq(classSessions.id, id));
    await audit(ctx, 'session.cancelled', { type: 'session', id }, { bookings: active.length });
  }
  return adminOne(ctx.tx, id);
}

/** Only a session nobody ever booked (409 IN_USE otherwise). */
export async function deleteSession(ctx: Ctx, id: string): Promise<void> {
  const [row] = await ctx.tx.delete(classSessions).where(eq(classSessions.id, id)).returning({ title: classSessions.title });
  if (!row) throw notFound('Session not found');
  await audit(ctx, 'session.deleted', { type: 'session', id }, { title: row.title });
}

/** A member adds someone who signed up elsewhere, optionally beyond the seats. */
export async function bookSessionFromAdmin(ctx: Ctx, id: string, input: z.infer<typeof AdminBookSession>): Promise<AdminSession & { bookings: BookingDto[] }> {
  const row = await lockedRow(ctx.tx, id);
  const { classCapacity, currency } = await getSettings(ctx.tx);
  const chosen = await resolve(ctx.tx, row, input);
  const left = seatsLeft(row.session, classCapacity, await occupiedBetween(ctx.tx, chosen.period.start, chosen.period.end), chosen.period.start, chosen.period.end);
  if (input.people > left && !input.allowOverbook) throw conflict('SESSION_FULL', 'Not enough seats left', { left });
  await createSessionBooking(ctx, {
    sessionId: id, period: chosen.period, people: input.people, name: chosen.name, priceAmount: (chosen.price.priceAmount ?? 0) * input.people, priceText: classPriceLabel(chosen.price), currency,
    customer: input.customer, lineName: input.lineName, note: input.note, source: 'admin', status: 'confirmed',
  });
  return getSession(ctx.tx, id);
}
