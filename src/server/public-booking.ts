import { createHash, randomBytes } from 'node:crypto';
import { and, asc, desc, eq, exists, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Currency } from '../shared/settings.ts';
import { formatLocalDateTime, toZoned } from '../shared/time.ts';
import type { Ctx } from './audit.ts';
import { availability } from './availability.ts';
import { ACTIVE_STATUSES, createBooking, setBookingStatus, type BookingStatus } from './bookings.ts';
import { NewCustomer } from './customers.ts';
import { assets, bookings, classSessions, payments, services, staff, staffServices, type Booking } from './db/schema.ts';
import type { Tx } from './db/client.ts';
import { conflict, notFound } from './errors.ts';
import { getSettings, getStudioRow } from './studio.ts';
import { onlinePaymentEnabled } from './payments/config.ts';
import { expireHolds, paymentFor, startPayment } from './payments/service.ts';
import { publicPaymentStatus, type PublicPaymentStatus } from './payments/view.ts';

/*
 * What customers see and do without signing in: active services and staff only, and no other
 * customer's data. Same contract as AndyStudio's /public/:slug API, so the storefront is unchanged.
 */

const MINUTE = 60_000;
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export const PublicStaffQuery = z.object({ serviceId: z.uuid().optional() });
export const CreatePublicBooking = z.object({
  serviceId: z.uuid(),
  staffId: z.uuid().optional(),
  start: z.iso.datetime({ offset: true }),
  customer: NewCustomer,
  note: z.string().max(1000).optional(),
});
export const ManageBooking = z.object({ token: z.string().length(43) });
export const CancelPublicBooking = ManageBooking.extend({ reason: z.string().max(500).optional() });

export type PublicBookingDto = {
  /** staff is null for seats in a class session (`session`). */
  id: string; serviceName: string; staff: { id: string; displayName: string } | null;
  /** fixed classes have no announced end time. */
  session: { kind: 'fixed' | 'open' | 'market' } | null; people: number; priceText: string;
  start: Date; end: Date; startLocal: string; endLocal: string; status: BookingStatus;
  priceAmount: number; currency: Currency; cancellable: boolean; cancelDeadlineLocal: string;
  /** Online payment (LINE Pay); null when the booking was not paid online. */
  paymentStatus: PublicPaymentStatus;
};

export async function publicStudio(tx: Tx) {
  const row = await getStudioRow(tx);
  return {
    name: row.name, slug: 'wayee', timezone: row.timezone, currency: row.currency as Currency,
    minLeadMinutes: row.minLeadMinutes, maxAdvanceDays: row.maxAdvanceDays, cancelCutoffMinutes: row.cancelCutoffMinutes, requireConfirmation: row.requireConfirmation,
    /** Priced TWD services are paid with LINE Pay before the booking is confirmed. */
    onlinePayment: onlinePaymentEnabled(),
  };
}

/** Active staff providing `serviceId`. */
const providers = (tx: Tx, serviceId: typeof services.id) => tx.select({ one: sql`1` }).from(staffServices)
  .innerJoin(staff, eq(staff.id, staffServices.staffId))
  .where(and(eq(staffServices.serviceId, serviceId), eq(staff.active, true)));

/**
 * Active services that at least one active staff member provides, in display order, each with the
 * URL of its most recently uploaded image (`imageUrl`, null when none).
 */
export async function publicServices(tx: Tx) {
  const rows = await tx.select({ id: services.id, name: services.name, description: services.description, durationMin: services.durationMin, priceAmount: services.priceAmount, currency: services.currency })
    .from(services).where(and(eq(services.active, true), exists(providers(tx, services.id))))
    .orderBy(asc(services.sortOrder), asc(services.createdAt));
  const images = rows.length
    ? await tx.selectDistinctOn([assets.serviceId], { serviceId: assets.serviceId, url: assets.url }).from(assets)
      .where(and(eq(assets.kind, 'service-image'), inArray(assets.serviceId, rows.map((r) => r.id))))
      .orderBy(assets.serviceId, desc(assets.createdAt))
    : [];
  return rows.map((r) => ({ ...r, currency: r.currency as Currency, imageUrl: images.find((i) => i.serviceId === r.id)?.url ?? null }));
}

/** Active staff with their active services, optionally only those providing one service. */
export async function publicStaff(tx: Tx, serviceId?: string) {
  const people = await tx.select({ id: staff.id, displayName: staff.displayName, title: staff.title }).from(staff)
    .where(eq(staff.active, true)).orderBy(asc(staff.sortOrder), asc(staff.createdAt));
  const links = people.length
    ? await tx.select({ staffId: staffServices.staffId, serviceId: staffServices.serviceId }).from(staffServices)
      .innerJoin(services, eq(services.id, staffServices.serviceId))
      .where(and(eq(services.active, true), inArray(staffServices.staffId, people.map((p) => p.id))))
      .orderBy(asc(services.sortOrder))
    : [];
  return people
    .map((p) => ({ ...p, serviceIds: links.filter((l) => l.staffId === p.id).map((l) => l.serviceId) }))
    .filter((p) => (serviceId ? p.serviceIds.includes(serviceId) : p.serviceIds.length > 0));
}

/** Expired payment holds are released first, so their time shows as free. */
export async function publicAvailability(tx: Tx, query: Parameters<typeof availability>[1]) {
  await expireHolds(tx);
  return availability(tx, query);
}

export type PublicBookingCreated = {
  booking: PublicBookingDto;
  /** Absent while payment is due: the code is shown and emailed once paid. */
  manageToken?: string;
  manageTokenEmailed: boolean;
  /** Present when the customer must now pay on `paymentUrl` (LINE Pay). */
  payment?: { orderId: string; paymentUrl: string };
};

/**
 * Books an offered slot. Without a staff member, the first one free at that start (display order) is
 * assigned. A slot taken meanwhile answers 409 SLOT_UNAVAILABLE or BOOKING_CONFLICT. A priced service
 * with online payment on is held awaiting_payment and answered with LINE Pay's payment page, plus a
 * receipt cookie for this browser (`cookie`).
 */
export async function bookPublic(ctx: Ctx, input: z.infer<typeof CreatePublicBooking>): Promise<PublicBookingCreated & { cookie?: string }> {
  await expireHolds(ctx.tx);
  const settings = await getSettings(ctx.tx);
  const pay = await paymentFor(ctx.tx, input.serviceId);
  const start = new Date(input.start);
  const date = toZoned(start, settings.timezone).date;
  const { slots } = await availability(ctx.tx, { serviceId: input.serviceId, from: date, to: date, staffId: input.staffId });
  const slot = slots.find((s) => s.start.getTime() === start.getTime());
  if (!slot) throw conflict('SLOT_UNAVAILABLE', 'This time is no longer available');
  const token = randomBytes(32).toString('base64url');
  const { id, manageTokenEmailed } = await createBooking(ctx, {
    serviceId: input.serviceId, staffId: slot.staffId, start, customer: input.customer,
    status: pay ? 'awaiting_payment' : settings.requireConfirmation ? 'pending' : 'confirmed', source: 'public', note: input.note,
    manageTokenHash: hashToken(token), manageToken: token,
  });
  if (pay) {
    const { orderId, paymentUrl, cookie } = await startPayment(ctx, pay, id, token);
    return { booking: await view(ctx.tx, await byId(ctx.tx, id)), manageTokenEmailed: false, payment: { orderId, paymentUrl }, cookie };
  }
  // Conservative: only promise the email when this request gave an address to send it to.
  return { booking: await view(ctx.tx, await byId(ctx.tx, id)), manageToken: token, manageTokenEmailed: manageTokenEmailed && !!input.customer.email };
}

export async function manageBooking(tx: Tx, token: string): Promise<PublicBookingDto> {
  return view(tx, await byToken(tx, token));
}

export async function cancelWithToken(ctx: Ctx, token: string, reason?: string): Promise<PublicBookingDto> {
  return cancelBooking(ctx, await byToken(ctx.tx, token), reason);
}

/** Bookings that have not ended, for a customer who completed email recovery verification. */
export async function recoveredBookings(tx: Tx, customerId: string): Promise<PublicBookingDto[]> {
  const rows = await tx.select().from(bookings).where(and(eq(bookings.customerId, customerId), sql`upper(${bookings.period}) > now()`)).orderBy(sql`lower(${bookings.period})`);
  return Promise.all(rows.map((row) => view(tx, row)));
}

export async function cancelRecovered(ctx: Ctx, customerId: string, bookingId: string, reason?: string): Promise<PublicBookingDto> {
  const [booking] = await ctx.tx.select().from(bookings).where(and(eq(bookings.customerId, customerId), eq(bookings.id, bookingId), sql`upper(${bookings.period}) > now()`));
  if (!booking) throw notFound();
  return cancelBooking(ctx, booking, reason);
}

async function cancelBooking(ctx: Ctx, booking: Booking, reason?: string): Promise<PublicBookingDto> {
  const { cancelCutoffMinutes } = await getSettings(ctx.tx);
  if (!ACTIVE_STATUSES.includes(booking.status)) throw conflict('BOOKING_NOT_ACTIVE', `The booking is ${booking.status}`);
  if (Date.now() > booking.period.start.getTime() - cancelCutoffMinutes * MINUTE) {
    throw conflict('CANCEL_CUTOFF_PASSED', 'It is too late to cancel online; please contact the studio');
  }
  await setBookingStatus(ctx, booking.id, 'cancelled', reason?.trim() ?? '');
  return view(ctx.tx, await byId(ctx.tx, booking.id));
}

async function byToken(tx: Tx, token: string): Promise<Booking> {
  const [row] = await tx.select().from(bookings).where(and(eq(bookings.manageTokenHash, hashToken(token)), sql`upper(${bookings.period}) > now()`));
  // Unknown and ended bookings look the same.
  if (!row) throw notFound();
  return row;
}

export async function byId(tx: Tx, id: string): Promise<Booking> {
  const [row] = await tx.select().from(bookings).where(eq(bookings.id, id));
  return row!;
}

export async function view(tx: Tx, b: Booking): Promise<PublicBookingDto> {
  const { timezone, cancelCutoffMinutes } = await getSettings(tx);
  const [person] = b.staffId ? await tx.select({ id: staff.id, displayName: staff.displayName }).from(staff).where(eq(staff.id, b.staffId)) : [];
  const [session] = b.sessionId ? await tx.select({ kind: classSessions.kind }).from(classSessions).where(eq(classSessions.id, b.sessionId)) : [];
  const [payment] = await tx.select({ status: payments.status, amount: payments.amount, refundedAmount: payments.refundedAmount }).from(payments).where(eq(payments.bookingId, b.id));
  const deadline = new Date(b.period.start.getTime() - cancelCutoffMinutes * MINUTE);
  return {
    id: b.id, serviceName: b.serviceName, staff: person ?? null, session: session ?? null, people: b.people, priceText: b.priceText, start: b.period.start, end: b.period.end,
    startLocal: formatLocalDateTime(b.period.start, timezone), endLocal: formatLocalDateTime(b.period.end, timezone),
    status: b.status, priceAmount: b.priceAmount, currency: b.currency as Currency,
    cancellable: ACTIVE_STATUSES.includes(b.status) && Date.now() <= deadline.getTime(),
    cancelDeadlineLocal: formatLocalDateTime(deadline, timezone),
    paymentStatus: publicPaymentStatus(payment),
  };
}
