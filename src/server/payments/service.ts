import { randomBytes } from 'node:crypto';
import { and, eq, isNotNull, isNull, lt, lte, sql } from 'drizzle-orm';
import { z } from 'zod';
import { audit, type Ctx } from '../audit.ts';
import { setBookingStatus } from '../bookings.ts';
import { withTx, type Tx } from '../db/client.ts';
import { bookings, paymentRefunds, payments, services, studio, type Payment } from '../db/schema.ts';
import { conflict, HttpError, notFound } from '../errors.ts';
import { decryptManageToken, encryptManageToken } from '../manage-token-secret.ts';
import { linePayConfig, type LinePayConfig } from './config.ts';
import type { LinePayResult } from './linepay.ts';

/*
 * LINE Pay for bookings. A priced booking is created awaiting_payment (holding its time), LINE Pay
 * is asked for a payment page, and the customer is sent there. LINE Pay sends the customer back to
 * the confirm URL, where the server captures the amount stored here (never one from the URL) and
 * the booking becomes confirmed. An unpaid hold ends after HOLD_MINUTES.
 *
 * Once Confirm has been called, only an answer from LINE Pay (directly or through the Check API)
 * ends the payment: a lost answer is reconciled by the cron sweep, never guessed.
 */

export const HOLD_MINUTES = 20;
/** A confirm started this recently is still running: do not start another one. */
const CONFIRM_RUNNING_MS = 90_000;
/** Reconcile payments whose confirm answer was lost after this long. */
const RECONCILE_AFTER_MS = 2 * 60_000;
const sys = (tx: Tx): Ctx => ({ tx, userId: null });

export const RECEIPT_COOKIE = 'wayee_payment';
export const OrderId = z.string().regex(/^[A-Za-z0-9_-]{16,64}$/);
export const TransactionId = z.string().regex(/^\d{1,20}$/);

export const newOrderId = () => `WY${Date.now().toString(36)}${randomBytes(12).toString('base64url')}`;

/** The payment configuration when this service must be paid online, otherwise null. */
export async function paymentFor(tx: Tx, serviceId: string): Promise<LinePayConfig | null> {
  const [service] = await tx.select({ priceAmount: services.priceAmount, currency: services.currency }).from(services).where(eq(services.id, serviceId));
  // LINE Pay is used for TWD only; free services are booked as before.
  if (!service || service.priceAmount <= 0 || service.currency !== 'TWD') return null;
  return linePayConfig();
}

/**
 * Asks LINE Pay for a payment page for a booking just created awaiting_payment, in the booking's
 * transaction: if LINE Pay refuses, the booking is rolled back. Returns the page and the receipt
 * cookie that lets this browser see the management code once paid.
 */
export async function startPayment(ctx: Ctx, config: LinePayConfig, bookingId: string, manageToken: string): Promise<{ orderId: string; paymentUrl: string; cookie: string }> {
  const [row] = await ctx.tx.select({ booking: bookings, studioName: studio.name }).from(bookings).innerJoin(studio, eq(studio.id, 1)).where(eq(bookings.id, bookingId));
  const booking = row!.booking;
  const orderId = newOrderId();
  const base = `${config.siteUrl}/api/booking/payment/linepay`;
  const answer = await config.client.request({
    orderId, amount: booking.priceAmount, currency: 'TWD', packageName: row!.studioName.slice(0, 100), productName: booking.serviceName.slice(0, 100),
    confirmUrl: `${base}/confirm`, cancelUrl: `${base}/cancel?orderId=${orderId}`,
  });
  if (answer.outcome !== 'ok') {
    console.error('LINE Pay request failed', { outcome: answer.outcome, code: answer.code });
    throw new HttpError(502, 'PAYMENT_UNAVAILABLE', 'LINE Pay is not available right now; nothing was booked');
  }
  if (!isPaymentPage(answer.info.paymentUrl, config.siteUrl)) throw new HttpError(502, 'PAYMENT_UNAVAILABLE', 'Unexpected payment page');
  const sealed = encryptManageToken(manageToken, bookingId, config.sealKey);
  await ctx.tx.insert(payments).values({
    bookingId, orderId, transactionId: answer.info.transactionId, amount: booking.priceAmount, currency: 'TWD', status: 'requested',
    expiresAt: new Date(Date.now() + HOLD_MINUTES * 60_000), manageTokenEncrypted: sealed,
  });
  await audit(ctx, 'payment.requested', { type: 'booking', id: bookingId }, { orderId, amount: booking.priceAmount });
  return { orderId, paymentUrl: answer.info.paymentUrl, cookie: receiptCookie(`${orderId}~${sealed}`, HOLD_MINUTES * 60 + 3600) };
}

/** LINE Pay pages only (or this site's own mock page in development). */
export function isPaymentPage(url: string, siteUrl: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.origin === siteUrl && parsed.pathname === '/api/booking/payment/linepay/mock') return true;
    return parsed.protocol === 'https:' && (parsed.hostname === 'line.me' || parsed.hostname.endsWith('.line.me'));
  } catch {
    return false;
  }
}

export function receiptCookie(value: string, maxAge: number): string {
  const secure = process.env.COOKIE_SECURE === 'false' ? '' : '; Secure';
  // Lax: the cookie must come along when LINE Pay sends the browser back (a cross-site navigation).
  return `${RECEIPT_COOKIE}=${value}; Path=/api/booking; HttpOnly; SameSite=Lax${secure}; Max-Age=${maxAge}`;
}

export function readReceiptCookie(request: Request): { orderId: string; sealed: string } | undefined {
  for (const part of (request.headers.get('cookie') ?? '').split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name !== RECEIPT_COOKIE) continue;
    const [orderId, sealed] = rest.join('=').split('~');
    if (orderId && sealed && OrderId.safeParse(orderId).success && sealed.length < 500) return { orderId, sealed };
  }
  return undefined;
}

/**
 * Ends unpaid holds that ran out and were never sent to Confirm: the payment expires and the booking
 * is cancelled, releasing its time. Database only, so booking and availability requests can run it.
 */
export async function expireHolds(tx: Tx, limit = 50): Promise<number> {
  const due = await tx.select({ id: payments.id }).from(payments)
    .where(and(eq(payments.status, 'requested'), lte(payments.expiresAt, new Date()), isNull(payments.confirmAttemptedAt)))
    .limit(limit).for('update', { skipLocked: true });
  for (const { id } of due) await closePayment(tx, id, 'expired', 'HOLD_EXPIRED');
  return due.length;
}

/** requested → failed / cancelled / expired, and its booking (if still awaiting payment) → cancelled. */
async function closePayment(tx: Tx, paymentId: string, status: 'failed' | 'cancelled' | 'expired', code: string): Promise<void> {
  const [p] = await tx.select().from(payments).where(eq(payments.id, paymentId)).for('update');
  if (!p || p.status !== 'requested') return;
  await tx.update(payments).set({ status, failureCode: code.slice(0, 20), manageTokenEncrypted: null }).where(eq(payments.id, paymentId));
  const [b] = await tx.select({ status: bookings.status }).from(bookings).where(eq(bookings.id, p.bookingId));
  const reason = { failed: '付款失敗', cancelled: '顧客取消付款', expired: '付款逾時' }[status];
  if (b?.status === 'awaiting_payment') await setBookingStatus(sys(tx), p.bookingId, 'cancelled', reason);
  await audit(sys(tx), `payment.${status}`, { type: 'booking', id: p.bookingId }, { orderId: p.orderId, code });
}

/** requested → paid; the booking (if still awaiting payment) → confirmed with its first emails. */
async function markPaid(paymentId: string, sealKey: string): Promise<void> {
  await withTx(async (tx) => {
    const [p] = await tx.select().from(payments).where(eq(payments.id, paymentId)).for('update');
    if (!p || p.status === 'paid') return;
    await tx.update(payments).set({ status: 'paid', paidAt: new Date(), failureCode: null, manageTokenEncrypted: null }).where(eq(payments.id, paymentId));
    const [b] = await tx.select({ status: bookings.status }).from(bookings).where(eq(bookings.id, p.bookingId));
    if (b?.status === 'awaiting_payment') {
      const manageToken = p.manageTokenEncrypted ? decryptManageToken(p.manageTokenEncrypted, p.bookingId, sealKey) : undefined;
      await setBookingStatus(sys(tx), p.bookingId, 'confirmed', '已完成 LINE Pay 付款', { manageToken });
    }
    // Paid after the booking ended otherwise (e.g. the studio cancelled it): the admin lists it for a refund.
    await audit(sys(tx), 'payment.paid', { type: 'booking', id: p.bookingId }, { orderId: p.orderId, amount: p.amount, bookingStatus: b?.status ?? null });
  });
}

/** Applies a Confirm answer. Unknown answers are reconciled through the Check API. */
async function settleConfirm(payment: Payment, config: LinePayConfig, answer: LinePayResult<unknown>, depth = 0): Promise<void> {
  if (answer.outcome === 'ok') return markPaid(payment.id, config.sealKey);
  if (answer.outcome === 'declined') {
    console.warn('LINE Pay confirm declined', { orderId: payment.orderId, code: answer.code });
    return withTx((tx) => closePayment(tx, payment.id, 'failed', answer.code));
  }
  if (depth === 0) return reconcile(payment, config, 1);
}

/**
 * Asks LINE Pay what happened to a payment whose confirm answer was lost, and acts on it: captured →
 * paid; approved but not captured → confirm again; cancelled or failed → closed. Still unclear →
 * left for the next sweep.
 */
async function reconcile(payment: Payment, config: LinePayConfig, depth = 0): Promise<void> {
  if (!payment.transactionId) return;
  const check = await config.client.check(payment.transactionId);
  if (check.outcome === 'unknown') return;
  if (check.outcome === 'declined') return withTx((tx) => closePayment(tx, payment.id, 'failed', check.code));
  const { state } = check.info;
  if (state === 'completed') return markPaid(payment.id, config.sealKey);
  if (state === 'cancelled' || state === 'failed') return withTx((tx) => closePayment(tx, payment.id, state === 'cancelled' ? 'cancelled' : 'failed', `CHECK_${state.toUpperCase()}`));
  if (state === 'authorized' && depth < 2) {
    await withTx((tx) => tx.update(payments).set({ confirmAttemptedAt: new Date() }).where(eq(payments.id, payment.id)));
    return settleConfirm(payment, config, await config.client.confirm(payment.transactionId, payment.amount, 'TWD'), depth);
  }
  // Still waiting for the customer: once the hold is over, no confirm will follow.
  if (state === 'waiting' && payment.expiresAt.getTime() < Date.now()) return withTx((tx) => closePayment(tx, payment.id, 'expired', 'HOLD_EXPIRED'));
}

/**
 * LINE Pay sent the customer back after approving. Captures the stored amount once, however often
 * the URL is opened. A hold that ended meanwhile is not captured: the approval lapses unpaid.
 */
export async function confirmFromRedirect(orderId: string, transactionId: string): Promise<void> {
  const config = linePayConfig();
  if (!config) return;
  const claim = await withTx(async (tx): Promise<{ payment: Payment; action: 'confirm' | 'reconcile' } | null> => {
    const [p] = await tx.select().from(payments).where(eq(payments.orderId, orderId)).for('update');
    if (!p || p.transactionId !== transactionId || p.status !== 'requested') return null;
    if (p.confirmAttemptedAt) return Date.now() - p.confirmAttemptedAt.getTime() < CONFIRM_RUNNING_MS ? null : { payment: p, action: 'reconcile' };
    const [b] = await tx.select({ status: bookings.status }).from(bookings).where(eq(bookings.id, p.bookingId)).for('update');
    if (p.expiresAt.getTime() <= Date.now() || !b || !['awaiting_payment', 'pending', 'confirmed'].includes(b.status)) {
      await closePayment(tx, p.id, p.expiresAt.getTime() <= Date.now() ? 'expired' : 'cancelled', 'BOOKING_ENDED');
      return null;
    }
    await tx.update(payments).set({ confirmAttemptedAt: new Date() }).where(eq(payments.id, p.id));
    return { payment: p, action: 'confirm' };
  });
  if (!claim) return;
  if (claim.action === 'reconcile') return reconcile(claim.payment, config);
  return settleConfirm(claim.payment, config, await config.client.confirm(transactionId, claim.payment.amount, 'TWD'));
}

/** The customer cancelled on LINE Pay: the hold ends now (unless a confirm already started). */
export async function cancelFromRedirect(orderId: string): Promise<void> {
  await withTx(async (tx) => {
    const [p] = await tx.select().from(payments).where(eq(payments.orderId, orderId)).for('update');
    if (p && p.status === 'requested' && !p.confirmAttemptedAt) await closePayment(tx, p.id, 'cancelled', 'CUSTOMER_CANCELLED');
  });
}

/** Cron: expired holds, and payments whose confirm answer was lost. */
export async function sweepPayments(): Promise<{ expired: number; reconciled: number }> {
  let config: LinePayConfig | null = null;
  try {
    config = linePayConfig();
  } catch (error) {
    console.error('Payment sweep skipped', error instanceof Error ? error.message : error);
  }
  const expired = await withTx((tx) => expireHolds(tx, 200));
  if (!config) return { expired, reconciled: 0 };
  const stale = await withTx((tx) => tx.select().from(payments)
    .where(and(eq(payments.status, 'requested'), isNotNull(payments.confirmAttemptedAt), lt(payments.confirmAttemptedAt, new Date(Date.now() - RECONCILE_AFTER_MS))))
    .limit(20));
  for (const payment of stale) await reconcile(payment, config);
  return { expired, reconciled: stale.length };
}

export type PaymentResultState = 'waiting' | 'processing' | 'paid' | 'cancelled' | 'expired' | 'failed';

/** Where a payment stands, for the page LINE Pay sends the customer back to. */
export async function paymentState(orderId: string, reconcileLost = true): Promise<{ state: PaymentResultState; payment: Payment } | null> {
  const [p] = await withTx((tx) => tx.select().from(payments).where(eq(payments.orderId, orderId)));
  if (!p) return null;
  const state: PaymentResultState = p.status === 'requested' ? (p.confirmAttemptedAt ? 'processing' : 'waiting') : p.status;
  // A lost confirm answer: ask LINE Pay now rather than waiting for the sweep.
  if (reconcileLost && state === 'processing' && Date.now() - p.confirmAttemptedAt!.getTime() > 15_000) {
    const config = linePayConfig();
    if (config) {
      await reconcile(p, config);
      return paymentState(orderId, false);
    }
  }
  return { state, payment: p };
}

/** The management code sealed in this browser's receipt cookie, if it belongs to `payment`. */
export function receiptToken(request: Request, payment: Payment): string | undefined {
  const receipt = readReceiptCookie(request);
  const config = linePayConfig();
  if (!receipt || !config || receipt.orderId !== payment.orderId) return undefined;
  return decryptManageToken(receipt.sealed, payment.bookingId, config.sealKey);
}

export const RefundInput = z.strictObject({ amount: z.int().min(1).max(10_000_000), reason: z.string().max(500).optional() });
export const CloseRefundInput = z.strictObject({ reason: z.string().max(500).optional() });

/**
 * Refunds part or all of a booking's paid amount through LINE Pay. The payment row stays locked
 * during the call, so two refunds never overlap. An unknown answer records nothing: the member is
 * told to check the LINE Pay merchant center before trying again.
 */
export async function refundBooking(ctx: Ctx, bookingId: string, input: z.infer<typeof RefundInput>): Promise<void> {
  const [p] = await ctx.tx.select().from(payments).where(eq(payments.bookingId, bookingId)).for('update');
  if (!p) throw notFound('This booking has no online payment');
  if (p.status !== 'paid' || !p.transactionId) throw conflict('PAYMENT_NOT_PAID', 'Only a paid payment can be refunded');
  const refundable = p.amount - p.refundedAmount;
  if (input.amount > refundable) throw conflict('REFUND_TOO_LARGE', `At most ${refundable} can be refunded`, { refundableAmount: refundable });
  const config = linePayConfig();
  if (!config) throw new HttpError(503, 'PAYMENT_NOT_CONFIGURED', 'LINE Pay is not configured');
  const answer = await config.client.refund(p.transactionId, input.amount);
  if (answer.outcome === 'unknown') {
    console.error('LINE Pay refund answer lost', { orderId: p.orderId, code: answer.code });
    throw new HttpError(502, 'REFUND_UNKNOWN', 'LINE Pay did not answer; check the merchant center before trying again');
  }
  if (answer.outcome === 'declined') throw conflict('REFUND_DECLINED', `LINE Pay refused the refund (${answer.code})`, { providerCode: answer.code });
  await ctx.tx.insert(paymentRefunds).values({
    paymentId: p.id, amount: input.amount, reason: input.reason?.trim() ?? '', refundTransactionId: answer.info.refundTransactionId, actorUserId: ctx.userId,
  });
  await ctx.tx.update(payments).set({ refundedAmount: sql`${payments.refundedAmount} + ${input.amount}` }).where(eq(payments.id, p.id));
  await audit(ctx, 'payment.refunded', { type: 'booking', id: bookingId }, { orderId: p.orderId, amount: input.amount, refundedTotal: p.refundedAmount + input.amount });
}

/** The studio decides not to refund (the rest of) a cancelled booking's payment. */
export async function closeRefund(ctx: Ctx, bookingId: string, reason?: string): Promise<void> {
  const [p] = await ctx.tx.select().from(payments).where(eq(payments.bookingId, bookingId)).for('update');
  if (!p || p.status !== 'paid') throw conflict('PAYMENT_NOT_PAID', 'Only a paid payment has refunds to close');
  if (p.refundClosedAt) return;
  await ctx.tx.update(payments).set({ refundClosedAt: new Date() }).where(eq(payments.id, p.id));
  await audit(ctx, 'payment.refund_closed', { type: 'booking', id: bookingId }, { orderId: p.orderId, reason: reason?.trim() ?? '', notRefunded: p.amount - p.refundedAmount });
}
