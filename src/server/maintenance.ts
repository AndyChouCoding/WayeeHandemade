import { lte, sql } from 'drizzle-orm';
import { purgeExpiredResetTokens } from './auth/accounts.ts';
import { purgeExpiredSessions } from './auth/sessions.ts';
import { withTx } from './db/client.ts';
import { loginFailures, publicBookingRecoveries, publicRateHits } from './db/schema.ts';
import { deliverDue } from './notifications.ts';
import { sweepPayments } from './payments/service.ts';

/** The cron sweep: payment holds and lost LINE Pay answers, due emails (reminders, anything `after` missed) and expired secrets. */
export async function runMaintenance(): Promise<Record<string, number>> {
  const paymentSweep = await sweepPayments();
  const purged = await withTx(async (tx) => {
    const dayAgo = sql`now() - interval '1 day'`;
    return {
      sessions: await purgeExpiredSessions(tx),
      passwordResetTokens: await purgeExpiredResetTokens(tx),
      loginFailures: (await tx.delete(loginFailures).where(lte(loginFailures.failedAt, dayAgo)).returning({ id: loginFailures.id })).length,
      recoveries: (await tx.delete(publicBookingRecoveries).where(lte(publicBookingRecoveries.createdAt, dayAgo)).returning({ id: publicBookingRecoveries.id })).length,
      rateHits: (await tx.delete(publicRateHits).where(lte(publicRateHits.createdAt, dayAgo)).returning({ id: publicRateHits.id })).length,
    };
  });
  let sent = 0;
  let skipped = 0;
  // Bounded: a backlog is worked off over several runs.
  for (let round = 0; round < 8; round += 1) {
    const batch = await deliverDue(25);
    sent += batch.sent;
    skipped += batch.skipped;
    if (batch.sent + batch.skipped < 25) break;
  }
  return { ...purged, paymentHoldsExpired: paymentSweep.expired, paymentsReconciled: paymentSweep.reconciled, emailsSent: sent, emailsSkipped: skipped };
}
