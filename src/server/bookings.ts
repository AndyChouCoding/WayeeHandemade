import { and, asc, eq, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import type { Currency } from '../shared/settings.ts';
import { addDays, daysBetween, formatLocalDateTime, fromZoned, parseLocalDateTime } from '../shared/time.ts';
import { audit, type Ctx } from './audit.ts';
import { assertProvides } from './catalog.ts';
import { findOrCreateCustomer, NewCustomer } from './customers.ts';
import { bookingEvents, bookings, classSessions, customers, services, type Booking, type BookingEvent, type Period, type SessionKind } from './db/schema.ts';
import type { Tx } from './db/client.ts';
import { badRequest, conflict, notFound } from './errors.ts';
import { enqueueCreated, enqueueEvent } from './notifications.ts';
import { adminPayment, type AdminPaymentDto } from './payments/view.ts';
import { LocalDate, LocalDateTime } from './schedules.ts';
import { getSettings } from './studio.ts';

const MINUTE = 60_000;
export const BOOKING_STATUSES = ['pending', 'confirmed', 'cancelled', 'completed', 'no_show', 'awaiting_payment'] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];
export const MAX_BOOKING_LIST_DAYS = 62;

/**
 * Which status changes are allowed. Cancelled is final; completed and no-show may be corrected into
 * each other. A booking awaiting online payment is confirmed once paid, or cancelled.
 */
const TRANSITIONS: Record<BookingStatus, readonly BookingStatus[]> = {
  awaiting_payment: ['confirmed', 'cancelled'],
  pending: ['confirmed', 'cancelled'],
  confirmed: ['cancelled', 'completed', 'no_show'],
  completed: ['no_show'],
  no_show: ['completed'],
  cancelled: [],
};
/** Statuses that hold the staff member's time (the exclusion constraint covers exactly these). */
export const ACTIVE_STATUSES: readonly BookingStatus[] = ['pending', 'confirmed', 'awaiting_payment'];

export const ListBookings = z.object({
  from: LocalDate, to: LocalDate, staffId: z.uuid().optional(), customerId: z.uuid().optional(), status: z.enum(BOOKING_STATUSES).optional(),
});
export const CreateBooking = z.strictObject({
  serviceId: z.uuid(), staffId: z.uuid(), start: LocalDateTime,
  customerId: z.uuid().optional(), customer: NewCustomer.optional(),
  status: z.enum(['pending', 'confirmed']).optional(), note: z.string().max(1000).optional(),
});
export const RescheduleBooking = z.strictObject({ start: LocalDateTime, staffId: z.uuid().optional(), reason: z.string().max(500).optional() });
export const ChangeBookingStatus = z.strictObject({ status: z.enum(['confirmed', 'cancelled', 'completed', 'no_show']), reason: z.string().max(500).optional() });
export const UpdateBooking = z.strictObject({ note: z.string().max(1000) });

export type BookingDto = {
  /** Null for seats in a class session. */
  id: string; serviceId: string | null; serviceName: string; staffId: string | null;
  sessionId: string | null; sessionKind: SessionKind | null; people: number; priceText: string; lineName: string;
  customer: { id: string; name: string; phone: string | null; email: string | null };
  start: Date; end: Date; startLocal: string; endLocal: string; blockedStart: Date; blockedEnd: Date;
  status: BookingStatus; source: 'admin' | 'public'; priceAmount: number; currency: Currency; note: string; createdAt: Date; updatedAt: Date;
};
export type BookingEventDto = {
  type: BookingEvent['type']; fromStatus: BookingStatus | null; toStatus: BookingStatus | null;
  fromStartLocal: string | null; toStartLocal: string | null; fromStaffId: string | null; toStaffId: string | null;
  actorUserId: string | null; reason: string; createdAt: Date;
};
export type BookingDetailDto = BookingDto & { events: BookingEventDto[]; payment: AdminPaymentDto | null };

export interface NewBooking {
  serviceId: string;
  staffId: string;
  start: Date;
  customer: { id: string } | z.infer<typeof NewCustomer>;
  /** awaiting_payment: held while the customer pays online; no email until paid. */
  status: 'pending' | 'confirmed' | 'awaiting_payment';
  source: 'admin' | 'public';
  note?: string;
  /** SHA-256 of the customer's management token (public bookings). */
  manageTokenHash?: string;
  /** The plaintext token, never stored with the booking: only handed to the customer's first email. */
  manageToken?: string;
}

function query(tx: Tx, condition: SQL | undefined, order: 'oldest' | 'newest' = 'oldest') {
  return tx.select({ booking: bookings, customer: { id: customers.id, name: customers.name, phone: customers.phone, email: customers.email }, sessionKind: classSessions.kind })
    .from(bookings)
    .innerJoin(customers, eq(customers.id, bookings.customerId))
    .leftJoin(classSessions, eq(classSessions.id, bookings.sessionId))
    .where(condition)
    .orderBy(order === 'oldest' ? sql`lower(${bookings.period})` : sql`lower(${bookings.period}) DESC`, asc(bookings.staffId));
}

function toDto({ booking: b, customer, sessionKind }: { booking: Booking; customer: BookingDto['customer']; sessionKind: SessionKind | null }, timezone: string): BookingDto {
  return {
    id: b.id, serviceId: b.serviceId, serviceName: b.serviceName, staffId: b.staffId, customer,
    sessionId: b.sessionId, sessionKind, people: b.people, priceText: b.priceText, lineName: b.lineName,
    start: b.period.start, end: b.period.end,
    startLocal: formatLocalDateTime(b.period.start, timezone), endLocal: formatLocalDateTime(b.period.end, timezone),
    blockedStart: b.blockedPeriod.start, blockedEnd: b.blockedPeriod.end,
    status: b.status, source: b.source, priceAmount: b.priceAmount, currency: b.currency as Currency, note: b.note,
    createdAt: b.createdAt, updatedAt: b.updatedAt,
  };
}

const localStart = (period: Period | null, timezone: string) => (period ? formatLocalDateTime(period.start, timezone) : null);

/** Bookings overlapping the local dates `from`…`to`, by start. */
export async function listBookings(tx: Tx, { from, to, staffId, customerId, status }: z.infer<typeof ListBookings>): Promise<BookingDto[]> {
  if (daysBetween(from, to) < 0 || daysBetween(from, to) > MAX_BOOKING_LIST_DAYS) {
    throw badRequest(`to must be on or after from, at most ${MAX_BOOKING_LIST_DAYS} days later`);
  }
  const { timezone } = await getSettings(tx);
  const range = `[${fromZoned(from, 0, timezone).toISOString()},${fromZoned(addDays(to, 1), 0, timezone).toISOString()})`;
  const rows = await query(tx, and(
    sql`${bookings.period} && ${range}::tstzrange`,
    staffId ? eq(bookings.staffId, staffId) : undefined,
    customerId ? eq(bookings.customerId, customerId) : undefined,
    status ? eq(bookings.status, status) : undefined,
  ));
  return rows.map((r) => toDto(r, timezone));
}

/** A customer's bookings, newest first (404 for an unknown customer). */
export async function bookingsOfCustomer(tx: Tx, customerId: string, limit = 50): Promise<BookingDto[]> {
  const [customer] = await tx.select({ id: customers.id }).from(customers).where(eq(customers.id, customerId));
  if (!customer) throw notFound('Customer not found');
  const { timezone } = await getSettings(tx);
  const rows = await query(tx, eq(bookings.customerId, customerId), 'newest').limit(limit);
  return rows.map((r) => toDto(r, timezone));
}

/** Everyone who booked a class session, by time. */
export async function bookingsOfSession(tx: Tx, sessionId: string): Promise<BookingDto[]> {
  const { timezone } = await getSettings(tx);
  return (await query(tx, eq(bookings.sessionId, sessionId))).map((r) => toDto(r, timezone));
}

export async function getBooking(tx: Tx, id: string): Promise<BookingDetailDto> {
  const { timezone } = await getSettings(tx);
  const [row] = await query(tx, eq(bookings.id, id));
  if (!row) throw notFound('Booking not found');
  const events = await tx.select().from(bookingEvents).where(eq(bookingEvents.bookingId, id)).orderBy(asc(bookingEvents.createdAt));
  return {
    ...toDto(row, timezone),
    payment: await adminPayment(tx, id),
    events: events.map((e) => ({
      type: e.type, fromStatus: e.fromStatus, toStatus: e.toStatus,
      fromStartLocal: localStart(e.fromPeriod, timezone), toStartLocal: localStart(e.toPeriod, timezone),
      fromStaffId: e.fromStaffId, toStaffId: e.toStaffId, actorUserId: e.actorUserId, reason: e.reason, createdAt: e.createdAt,
    })),
  };
}

async function event(ctx: Ctx, bookingId: string, values: Partial<Omit<BookingEvent, 'id' | 'bookingId' | 'actorUserId' | 'createdAt'>> & Pick<BookingEvent, 'type'>): Promise<string> {
  const [row] = await ctx.tx.insert(bookingEvents).values({ bookingId, actorUserId: ctx.userId, ...values }).returning({ id: bookingEvents.id });
  return row!.id;
}

async function customerFor(ctx: Ctx, input: NewBooking['customer']): Promise<string> {
  if (!('id' in input)) return findOrCreateCustomer(ctx, input);
  const [customer] = await ctx.tx.select({ id: customers.id }).from(customers)
    .where(and(eq(customers.id, input.id), eq(customers.active, true))).for('share');
  if (!customer) throw badRequest('Unknown customer');
  return customer.id;
}

/**
 * Creates a booking, copying the service's name, price and timing. The staff member must provide the
 * service. An overlap with another active booking of the same person is refused by the database
 * (409 BOOKING_CONFLICT), however many requests race.
 */
export async function createBooking(ctx: Ctx, input: NewBooking): Promise<{ id: string; manageTokenEmailed: boolean }> {
  const [service] = await ctx.tx.select().from(services).where(eq(services.id, input.serviceId));
  if (!service) throw badRequest('Unknown service');
  await assertProvides(ctx.tx, input.staffId, input.serviceId);
  const customerId = await customerFor(ctx, input.customer);
  const period = { start: input.start, end: new Date(input.start.getTime() + service.durationMin * MINUTE) };
  const blocked = { start: new Date(period.start.getTime() - service.bufferBeforeMin * MINUTE), end: new Date(period.end.getTime() + service.bufferAfterMin * MINUTE) };
  const [row] = await ctx.tx.insert(bookings).values({
    serviceId: service.id, staffId: input.staffId, customerId, period, blockedPeriod: blocked,
    status: input.status, source: input.source, serviceName: service.name, priceAmount: service.priceAmount, currency: service.currency,
    note: input.note?.trim() ?? '', manageTokenHash: input.manageTokenHash ?? null,
  }).returning();
  const eventId = await event(ctx, row!.id, { type: 'created', toStatus: input.status, toPeriod: period, toStaffId: input.staffId });
  const manageTokenEmailed = input.status === 'awaiting_payment'
    ? false
    : await enqueueCreated(ctx, eventId, row!.id, input.status, period.start, input.source, input.manageToken);
  const { timezone } = await getSettings(ctx.tx);
  await audit(ctx, 'booking.created', { type: 'booking', id: row!.id }, {
    serviceName: service.name, staffId: input.staffId, start: formatLocalDateTime(period.start, timezone), source: input.source, byCustomer: ctx.userId === null,
  });
  return { id: row!.id, manageTokenEmailed };
}

export interface NewSessionBooking extends Omit<NewBooking, 'serviceId' | 'staffId' | 'start'> {
  sessionId: string;
  period: Period;
  people: number;
  name: string;
  /** For everyone together; 0 when the price is free text. */
  priceAmount: number;
  priceText: string;
  currency: string;
  lineName: string;
}

/** Records seats in a class session. The caller holds the seat lock and has checked the seats. */
export async function createSessionBooking(ctx: Ctx, input: NewSessionBooking): Promise<{ id: string; manageTokenEmailed: boolean }> {
  const customerId = await customerFor(ctx, input.customer);
  const [row] = await ctx.tx.insert(bookings).values({
    sessionId: input.sessionId, people: input.people, customerId, period: input.period, blockedPeriod: input.period,
    status: input.status, source: input.source, serviceName: input.name, priceAmount: input.priceAmount, priceText: input.priceText, currency: input.currency,
    lineName: input.lineName, note: input.note?.trim() ?? '', manageTokenHash: input.manageTokenHash ?? null,
  }).returning({ id: bookings.id });
  const eventId = await event(ctx, row!.id, { type: 'created', toStatus: input.status, toPeriod: input.period });
  const manageTokenEmailed = input.status === 'awaiting_payment'
    ? false
    : await enqueueCreated(ctx, eventId, row!.id, input.status, input.period.start, input.source, input.manageToken);
  const { timezone } = await getSettings(ctx.tx);
  await audit(ctx, 'booking.created', { type: 'booking', id: row!.id }, {
    serviceName: input.name, people: input.people, start: formatLocalDateTime(input.period.start, timezone), source: input.source, byCustomer: ctx.userId === null,
  });
  return { id: row!.id, manageTokenEmailed };
}

/** A member books from the admin: any start (not only offered slots), never overlapping. */
export async function createBookingFromAdmin(ctx: Ctx, input: z.infer<typeof CreateBooking>): Promise<BookingDetailDto> {
  if ((input.customerId === undefined) === (input.customer === undefined)) throw badRequest('Send either customerId or customer');
  const { timezone } = await getSettings(ctx.tx);
  const start = parseLocalDateTime(input.start, timezone);
  if (!start) throw badRequest('start must be a real date and time');
  const { id } = await createBooking(ctx, {
    serviceId: input.serviceId, staffId: input.staffId, start,
    customer: input.customerId ? { id: input.customerId } : input.customer!,
    status: input.status ?? 'confirmed', source: 'admin', note: input.note,
  });
  return getBooking(ctx.tx, id);
}

/** Locks the booking row: status changes and moves of one booking happen one after another. */
async function find(tx: Tx, id: string): Promise<Booking> {
  const [row] = await tx.select().from(bookings).where(eq(bookings.id, id)).for('update');
  if (!row) throw notFound('Booking not found');
  return row;
}

/** Moves an active booking to a new start (and optionally another person), keeping its duration and buffers. */
export async function rescheduleBooking(ctx: Ctx, id: string, input: z.infer<typeof RescheduleBooking>): Promise<BookingDetailDto> {
  const { timezone } = await getSettings(ctx.tx);
  const start = parseLocalDateTime(input.start, timezone);
  if (!start) throw badRequest('start must be a real date and time');
  const booking = await find(ctx.tx, id);
  if (!ACTIVE_STATUSES.includes(booking.status)) throw conflict('BOOKING_NOT_ACTIVE', `A ${booking.status} booking cannot be rescheduled`);
  if (!booking.staffId || !booking.serviceId) throw conflict('SESSION_BOOKING', 'A class session booking cannot be moved; cancel it and book another session');
  const toStaff = input.staffId ?? booking.staffId;
  if (toStaff !== booking.staffId) await assertProvides(ctx.tx, toStaff, booking.serviceId);
  const shift = start.getTime() - booking.period.start.getTime();
  if (shift === 0 && toStaff === booking.staffId) return getBooking(ctx.tx, id);
  const period = { start, end: new Date(booking.period.end.getTime() + shift) };
  const blocked = { start: new Date(booking.blockedPeriod.start.getTime() + shift), end: new Date(booking.blockedPeriod.end.getTime() + shift) };
  await ctx.tx.update(bookings).set({ period, blockedPeriod: blocked, staffId: toStaff }).where(eq(bookings.id, id));
  const eventId = await event(ctx, id, { type: 'rescheduled', fromPeriod: booking.period, toPeriod: period, fromStaffId: booking.staffId, toStaffId: toStaff, reason: input.reason?.trim() ?? '' });
  await enqueueEvent(ctx, eventId, id, 'rescheduled', period.start, booking.period.start, booking.status === 'confirmed');
  await audit(ctx, 'booking.rescheduled', { type: 'booking', id }, {
    from: formatLocalDateTime(booking.period.start, timezone), to: formatLocalDateTime(start, timezone),
    ...(toStaff !== booking.staffId && { fromStaffId: booking.staffId, toStaffId: toStaff }), byCustomer: ctx.userId === null,
  });
  return getBooking(ctx.tx, id);
}

/**
 * Changes a booking's status. A booking leaving awaiting_payment had no email yet: confirmed, it gets
 * the first ones (with `manageToken`, the code the customer has not seen in an email); cancelled
 * (payment not completed), none.
 */
export async function setBookingStatus(ctx: Ctx, id: string, status: BookingStatus, reason = '', options: { manageToken?: string } = {}): Promise<void> {
  const booking = await find(ctx.tx, id);
  if (booking.status === status) return;
  if (!TRANSITIONS[booking.status].includes(status)) throw conflict('INVALID_STATUS_CHANGE', `A ${booking.status} booking cannot become ${status}`);
  await ctx.tx.update(bookings).set({ status }).where(eq(bookings.id, id));
  const eventId = await event(ctx, id, { type: 'status_changed', fromStatus: booking.status, toStatus: status, reason });
  if (booking.status === 'awaiting_payment') {
    if (status === 'confirmed') await enqueueCreated(ctx, eventId, id, 'confirmed', booking.period.start, booking.source, options.manageToken);
  } else if (status === 'confirmed' || status === 'cancelled') {
    await enqueueEvent(ctx, eventId, id, status, booking.period.start);
  }
  await audit(ctx, 'booking.status_changed', { type: 'booking', id }, { from: booking.status, to: status, byCustomer: ctx.userId === null });
}

export async function changeBookingStatus(ctx: Ctx, id: string, status: BookingStatus, reason?: string): Promise<BookingDetailDto> {
  await setBookingStatus(ctx, id, status, reason?.trim() ?? '');
  return getBooking(ctx.tx, id);
}

export async function updateBookingNote(ctx: Ctx, id: string, note: string): Promise<BookingDetailDto> {
  const booking = await find(ctx.tx, id);
  if (booking.note !== note.trim()) {
    await ctx.tx.update(bookings).set({ note: note.trim() }).where(eq(bookings.id, id));
    await audit(ctx, 'booking.note_changed', { type: 'booking', id });
  }
  return getBooking(ctx.tx, id);
}
