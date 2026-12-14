import { and, asc, desc, eq, isNull, lt, sql } from 'drizzle-orm';
import { formatLocalDateTime } from '../../shared/time.ts';
import { bookings, customers, paymentRefunds, payments, type Payment } from '../db/schema.ts';
import type { Tx } from '../db/client.ts';
import { getSettings } from '../studio.ts';

/** What the customer sees: null when the booking had no online payment. */
export type PublicPaymentStatus = 'unpaid' | 'paid' | 'partially_refunded' | 'refunded' | null;

export type AdminPaymentDto = {
  orderId: string; transactionId: string | null; status: Payment['status']; amount: number; currency: string;
  refundedAmount: number; refundableAmount: number; paidAt: Date | null; failureCode: string | null;
  refundClosedAt: Date | null;
  /** Paid, booking cancelled, money left and the studio has not decided against refunding. */
  refundPending: boolean;
  refunds: { amount: number; reason: string; actorUserId: string | null; createdAt: Date }[];
};

export function publicPaymentStatus(p: Pick<Payment, 'status' | 'amount' | 'refundedAmount'> | undefined): PublicPaymentStatus {
  if (!p) return null;
  if (p.status !== 'paid') return 'unpaid';
  if (p.refundedAmount === 0) return 'paid';
  return p.refundedAmount >= p.amount ? 'refunded' : 'partially_refunded';
}

const refundPending = (p: Payment, bookingStatus: string) =>
  p.status === 'paid' && bookingStatus === 'cancelled' && p.refundedAmount < p.amount && !p.refundClosedAt;

export async function adminPayment(tx: Tx, bookingId: string): Promise<AdminPaymentDto | null> {
  const [row] = await tx.select({ payment: payments, bookingStatus: bookings.status }).from(payments)
    .innerJoin(bookings, eq(bookings.id, payments.bookingId)).where(eq(payments.bookingId, bookingId));
  if (!row) return null;
  const p = row.payment;
  const refunds = await tx.select().from(paymentRefunds).where(eq(paymentRefunds.paymentId, p.id)).orderBy(asc(paymentRefunds.createdAt));
  return {
    orderId: p.orderId, transactionId: p.transactionId, status: p.status, amount: p.amount, currency: p.currency,
    refundedAmount: p.refundedAmount, refundableAmount: p.status === 'paid' ? p.amount - p.refundedAmount : 0,
    paidAt: p.paidAt, failureCode: p.failureCode, refundClosedAt: p.refundClosedAt, refundPending: refundPending(p, row.bookingStatus),
    refunds: refunds.map((r) => ({ amount: r.amount, reason: r.reason, actorUserId: r.actorUserId, createdAt: r.createdAt })),
  };
}

export type RefundPendingDto = {
  bookingId: string; serviceName: string; customerName: string; startLocal: string; amount: number; refundableAmount: number; currency: string;
};

/** Cancelled bookings whose payment still awaits the studio's refund decision, latest first. */
export async function refundPendingList(tx: Tx): Promise<RefundPendingDto[]> {
  const { timezone } = await getSettings(tx);
  const rows = await tx.select({ payment: payments, booking: bookings, customerName: customers.name }).from(payments)
    .innerJoin(bookings, eq(bookings.id, payments.bookingId))
    .innerJoin(customers, eq(customers.id, bookings.customerId))
    .where(and(eq(payments.status, 'paid'), eq(bookings.status, 'cancelled'), isNull(payments.refundClosedAt), lt(payments.refundedAmount, payments.amount)))
    .orderBy(desc(sql`lower(${bookings.period})`)).limit(100);
  return rows.map(({ payment: p, booking: b, customerName }) => ({
    bookingId: b.id, serviceName: b.serviceName, customerName, startLocal: formatLocalDateTime(b.period.start, timezone),
    amount: p.amount, refundableAmount: p.amount - p.refundedAmount, currency: p.currency,
  }));
}
