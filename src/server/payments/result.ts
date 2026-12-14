import { eq } from 'drizzle-orm';
import { withTx } from '../db/client.ts';
import { bookings, customers, studio } from '../db/schema.ts';
import { mailConfigured } from '../mail/mailer.ts';
import { view, type PublicBookingDto } from '../public-booking.ts';
import { paymentState, receiptToken, type PaymentResultState } from './service.ts';

export type PaymentResultDto = {
  state: PaymentResultState;
  /** Only for the browser that started the payment (receipt cookie). */
  booking?: PublicBookingDto;
  manageToken?: string;
  manageTokenEmailed?: boolean;
};

/**
 * The page LINE Pay sends the customer back to. Anyone with the order id learns only the state;
 * the booking and its management code need this browser's receipt cookie.
 */
export async function paymentResult(request: Request, orderId: string): Promise<PaymentResultDto | null> {
  const found = await paymentState(orderId);
  if (!found) return null;
  const { state, payment } = found;
  const manageToken = receiptToken(request, payment);
  if (!manageToken) return { state };
  return withTx(async (tx) => {
    const [row] = await tx.select({ booking: bookings, email: customers.email, notify: studio.bookingNotificationsEnabled }).from(bookings)
      .innerJoin(customers, eq(customers.id, bookings.customerId)).innerJoin(studio, eq(studio.id, 1)).where(eq(bookings.id, payment.bookingId));
    if (!row) return { state };
    const booking = await view(tx, row.booking);
    if (state !== 'paid') return { state, booking };
    return { state, booking, manageToken, manageTokenEmailed: !!row.email && row.notify && mailConfigured() };
  });
}
