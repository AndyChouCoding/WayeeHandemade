import { and, asc, eq, isNull, lte } from 'drizzle-orm';
import { withTx } from './db/client.ts';
import { bookingNotifications, bookings, customers, payments, studio } from './db/schema.ts';
import type { Ctx } from './audit.ts';
import { adminBookingMail, type AdminBookingMailKind } from './mail/admin-booking-mail.ts';
import { bookingMail, type BookingMailKind } from './mail/booking-mail.ts';
import { mailConfigured, sendMail } from './mail/mailer.ts';
import { decryptManageToken, encryptManageToken } from './manage-token-secret.ts';

/*
 * Booking emails as a durable outbox (AndyStudio used a pg-boss queue). Rows are written in the
 * booking's transaction; after the response the route delivers them (next/server `after`), and the
 * cron sweep (/api/cron/maintenance) delivers anything still due, including reminders. A row is
 * claimed in its own transaction before SMTP, so no message is ever sent twice.
 */

const DAY = 24 * 60 * 60 * 1000;

/** 32-byte hex key that seals a management token until the customer's first email is claimed. */
const sealKey = () => (/^[0-9a-f]{64}$/i.test(process.env.MANAGE_TOKEN_KEY ?? '') ? process.env.MANAGE_TOKEN_KEY! : undefined);

async function notificationSettings(ctx: Ctx) {
  const [row] = await ctx.tx.select({
    customer: studio.bookingNotificationsEnabled,
    admin: studio.bookingAdminNotificationsEnabled,
    adminEmail: studio.bookingAdminNotificationEmail,
  }).from(studio);
  return { customer: row?.customer ?? false, admin: !!row?.admin && row.adminEmail !== '' };
}

async function enqueue(ctx: Ctx, key: string, audience: 'customer' | 'admin', bookingId: string, kind: BookingMailKind | AdminBookingMailKind, startAt: Date, options: { previousStartAt?: Date; dueAt?: Date; manageTokenEncrypted?: string } = {}): Promise<boolean> {
  const [row] = await ctx.tx.insert(bookingNotifications).values({
    bookingId, dedupeKey: key, audience, kind, startAt,
    previousStartAt: options.previousStartAt, dueAt: options.dueAt ?? new Date(), manageTokenEncrypted: options.manageTokenEncrypted,
  }).onConflictDoNothing().returning({ id: bookingNotifications.id });
  return !!row;
}

async function enqueueReminder(ctx: Ctx, bookingId: string, startAt: Date): Promise<void> {
  const dueAt = new Date(startAt.getTime() - DAY);
  if (dueAt.getTime() <= Date.now()) return;
  await enqueue(ctx, `customer:reminder:${bookingId}:${startAt.toISOString()}`, 'customer', bookingId, 'reminder', startAt, { dueAt });
}

/**
 * A new booking. The customer hears `confirmed` for a confirmed booking; a pending one booked on the
 * website hears `received`. A public booking's management token goes into that first email, sealed
 * until claimed. Returns whether the token will be emailed.
 */
export async function enqueueCreated(ctx: Ctx, eventId: string, bookingId: string, status: 'pending' | 'confirmed', startAt: Date, source: 'admin' | 'public', manageToken?: string): Promise<boolean> {
  const settings = await notificationSettings(ctx);
  if (settings.admin) await enqueue(ctx, `admin:event:${eventId}`, 'admin', bookingId, 'created', startAt);
  const first = status === 'confirmed' ? 'confirmed' : source === 'public' ? 'received' : undefined;
  if (!settings.customer || !first) return false;
  const key = sealKey();
  const sealed = manageToken && key ? encryptManageToken(manageToken, bookingId, key) : undefined;
  const queued = await enqueue(ctx, `customer:event:${eventId}`, 'customer', bookingId, first, startAt, { manageTokenEncrypted: sealed });
  if (status === 'confirmed') await enqueueReminder(ctx, bookingId, startAt);
  return queued && sealed !== undefined && mailConfigured();
}

export async function enqueueEvent(ctx: Ctx, eventId: string, bookingId: string, kind: 'confirmed' | 'rescheduled' | 'cancelled', startAt: Date, previousStartAt?: Date, customerEligible = true): Promise<void> {
  const settings = await notificationSettings(ctx);
  if (customerEligible && settings.customer) {
    await enqueue(ctx, `customer:event:${eventId}`, 'customer', bookingId, kind, startAt, { previousStartAt });
    if (kind !== 'cancelled') await enqueueReminder(ctx, bookingId, startAt);
  }
  if (settings.admin) await enqueue(ctx, `admin:event:${eventId}`, 'admin', bookingId, kind, startAt, { previousStartAt });
}

/** Claims, renders and sends one notification. Without mail configuration it stays queued. */
export async function deliver(notificationId: string): Promise<'sent' | 'skipped' | 'none'> {
  if (!mailConfigured()) return 'none';
  const message = await withTx(async (tx) => {
    const [notification] = await tx.select().from(bookingNotifications).where(and(
      eq(bookingNotifications.id, notificationId), isNull(bookingNotifications.claimedAt), isNull(bookingNotifications.skippedAt),
    )).for('update', { skipLocked: true });
    if (!notification) return null;
    const [row] = await tx.select({ booking: bookings, customer: customers, settings: studio })
      .from(bookings)
      .innerJoin(customers, eq(customers.id, bookings.customerId))
      .innerJoin(studio, eq(studio.id, 1))
      .where(eq(bookings.id, notification.bookingId));
    const current = row?.booking;
    const currentTime = current?.period.start.getTime();
    const matchingTime = currentTime === notification.startAt.getTime();
    const active = current?.status === 'pending' || current?.status === 'confirmed';
    const customerValid = notification.audience === 'customer' && row?.settings.bookingNotificationsEnabled && row.customer.email && current && (
      notification.kind === 'cancelled'
        ? current.status === 'cancelled'
        // Still sent if the studio confirmed it before delivery: it carries the management code.
        : notification.kind === 'received'
          ? active && matchingTime
          : current.status === 'confirmed' && matchingTime
            && (notification.kind !== 'reminder' || (Date.now() >= currentTime! - DAY && Date.now() < currentTime!))
    );
    const adminValid = notification.audience === 'admin' && row?.settings.bookingAdminNotificationsEnabled && row.settings.bookingAdminNotificationEmail && current && (
      (notification.kind === 'created' && active && matchingTime)
      || (notification.kind === 'cancelled' && current.status === 'cancelled' && matchingTime)
      || (notification.kind === 'confirmed' && current.status === 'confirmed' && matchingTime)
      || (notification.kind === 'rescheduled' && active && matchingTime)
    );
    // The management token never outlives the claim or skip, whatever happens next.
    if (!customerValid && !adminValid) {
      await tx.update(bookingNotifications).set({ skippedAt: new Date(), manageTokenEncrypted: null }).where(eq(bookingNotifications.id, notificationId));
      return 'skipped' as const;
    }
    await tx.update(bookingNotifications).set({ claimedAt: new Date(), manageTokenEncrypted: null }).where(eq(bookingNotifications.id, notificationId));
    const [payment] = notification.audience === 'admin'
      ? await tx.select({ status: payments.status, amount: payments.amount, refunded: payments.refundedAmount }).from(payments).where(eq(payments.bookingId, notification.bookingId))
      : [];
    const paidAmount = payment?.status === 'paid' && payment.refunded < payment.amount ? payment.amount - payment.refunded : undefined;
    const key = sealKey();
    const manageToken = notification.manageTokenEncrypted && key ? decryptManageToken(notification.manageTokenEncrypted, notification.bookingId, key) : undefined;
    const manageUrl = row!.settings.storefrontUrl ? new URL('/booking/manage', row!.settings.storefrontUrl).toString() : undefined;
    const common = { studioName: row!.settings.name, serviceName: row!.booking.serviceName, start: notification.startAt, timezone: row!.settings.timezone, ...(row!.booking.sessionId && { people: row!.booking.people, priceText: row!.booking.priceText }), previousStart: notification.previousStartAt ?? undefined };
    const mail = notification.audience === 'admin'
      ? adminBookingMail(notification.kind as AdminBookingMailKind, {
          ...common, to: row!.settings.bookingAdminNotificationEmail, customerName: row!.customer.name,
          customerEmail: row!.customer.email ?? undefined, customerPhone: row!.customer.phone ?? undefined, status: row!.booking.status, paidAmount, lineName: row!.booking.lineName,
        })
      : bookingMail(notification.kind as BookingMailKind, { ...common, to: row!.customer.email!, customerName: row!.customer.name, manageToken, manageUrl });
    return { ...mail, fromName: row!.settings.mailFromName || undefined, replyTo: row!.settings.mailReplyTo || undefined };
  });
  if (message === null) return 'none';
  if (message === 'skipped') return 'skipped';
  try {
    await sendMail(message);
  } catch (error) {
    // One attempt only (the claim is committed); log without the body, which may hold a code.
    console.error('Booking email failed', { notificationId, error: error instanceof Error ? error.message : String(error) });
    return 'none';
  }
  await withTx((tx) => tx.update(bookingNotifications).set({ sentAt: new Date() }).where(eq(bookingNotifications.id, notificationId)));
  return 'sent';
}

/** Delivers due notifications, oldest first (after a request, and from the cron sweep). */
export async function deliverDue(limit = 25): Promise<{ sent: number; skipped: number }> {
  const result = { sent: 0, skipped: 0 };
  if (!mailConfigured()) return result;
  const due = await withTx((tx) => tx.select({ id: bookingNotifications.id }).from(bookingNotifications)
    .where(and(isNull(bookingNotifications.claimedAt), isNull(bookingNotifications.skippedAt), lte(bookingNotifications.dueAt, new Date())))
    .orderBy(asc(bookingNotifications.dueAt)).limit(limit));
  for (const { id } of due) {
    const outcome = await deliver(id);
    if (outcome === 'sent') result.sent += 1;
    if (outcome === 'skipped') result.skipped += 1;
  }
  return result;
}
