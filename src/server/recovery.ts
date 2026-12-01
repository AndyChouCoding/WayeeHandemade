import { createHash, randomBytes, randomInt, scryptSync, timingSafeEqual } from 'node:crypto';
import { and, count, eq, gt, isNotNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { normalizePhone } from '../shared/booking.ts';
import type { Ctx } from './audit.ts';
import { withTx } from './db/client.ts';
import { customers, publicBookingRecoveries, studio } from './db/schema.ts';
import type { Tx } from './db/client.ts';
import { HttpError } from './errors.ts';
import { mailConfigured, sendMail } from './mail/mailer.ts';
import { bookingRecoveryMail } from './mail/recovery-mail.ts';
import { cancelRecovered, recoveredBookings, type PublicBookingDto } from './public-booking.ts';

/*
 * Lost management code: the customer proves who they are with an emailed one-time code. The answer
 * never reveals whether a customer exists; contact, code and session are stored only as hashes.
 */

const CODE_TTL_MINUTES = 10;
const SESSION_TTL_MINUTES = 15;
const CONTACT_WINDOW_MINUTES = 15;
const CONTACT_LIMIT = 3;
export const invalidCode = () => new HttpError(401, 'RECOVERY_CODE_INVALID', 'Invalid or expired code');
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const codeHash = (id: string, code: string) => scryptSync(code, id, 32);

export const RecoveryRequest = z.object({ name: z.string().min(1).max(100), contactType: z.enum(['email', 'phone']), contact: z.string().min(1).max(254) });
export const RecoveryVerify = z.object({ challengeId: z.uuid(), code: z.string().length(6) });
export const RecoverySession = z.object({ sessionToken: z.string().length(43) });
export const RecoveryCancel = RecoverySession.extend({ bookingId: z.uuid(), reason: z.string().max(500).optional() });

export async function requestRecovery(tx: Tx, input: z.infer<typeof RecoveryRequest>): Promise<{ challengeId: string; expiresInSeconds: number }> {
  const name = input.name.trim();
  const contact = input.contactType === 'phone' ? normalizePhone(input.contact) : input.contact.trim().toLowerCase();
  if (!name || !contact || (input.contactType === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact))) {
    throw new HttpError(400, 'INVALID_RECOVERY_REQUEST', 'Invalid recovery request');
  }
  const contactDigest = hash(`studio:${input.contactType}:${contact}`);
  // Serialize count-and-insert per contact so concurrent requests cannot bypass the limit.
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${contactDigest}, 0))`);
  const since = new Date(Date.now() - CONTACT_WINDOW_MINUTES * 60_000);
  const [contactCount] = await tx.select({ n: count() }).from(publicBookingRecoveries)
    .where(and(eq(publicBookingRecoveries.contactHash, contactDigest), gt(publicBookingRecoveries.createdAt, since)));
  const [customer] = (contactCount?.n ?? 0) < CONTACT_LIMIT
    ? await tx.select({ id: customers.id }).from(customers).where(and(
        eq(customers.active, true), isNotNull(customers.email), sql`lower(${customers.name}) = lower(${name})`,
        input.contactType === 'phone' ? eq(customers.phone, contact) : sql`lower(${customers.email}) = ${contact}`,
      )).limit(1)
    : [];
  const [challenge] = await tx.insert(publicBookingRecoveries).values({
    customerId: customer?.id, contactHash: contactDigest, codeHash: `pending:${randomBytes(32).toString('hex')}`,
    expiresAt: new Date(Date.now() + CODE_TTL_MINUTES * 60_000),
  }).returning({ id: publicBookingRecoveries.id });
  return { challengeId: challenge!.id, expiresInSeconds: CODE_TTL_MINUTES * 60 };
}

/** After the request commits: picks the code and emails it (only for a matched customer). */
export async function sendRecoveryCode(recoveryId: string): Promise<void> {
  if (!mailConfigured()) return;
  const message = await withTx(async (tx) => {
    const [row] = await tx.select({ recovery: publicBookingRecoveries, customer: customers, settings: studio })
      .from(publicBookingRecoveries)
      .innerJoin(customers, eq(customers.id, publicBookingRecoveries.customerId))
      .innerJoin(studio, eq(studio.id, 1))
      .where(and(eq(publicBookingRecoveries.id, recoveryId), gt(publicBookingRecoveries.expiresAt, new Date())))
      .for('update', { of: publicBookingRecoveries });
    if (!row?.customer.email || !row.recovery.codeHash.startsWith('pending:')) return null;
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    await tx.update(publicBookingRecoveries).set({ codeHash: codeHash(recoveryId, code).toString('hex') }).where(eq(publicBookingRecoveries.id, recoveryId));
    return {
      ...bookingRecoveryMail({ to: row.customer.email, customerName: row.customer.name, studioName: row.settings.name, code, ttlMinutes: CODE_TTL_MINUTES }),
      fromName: row.settings.mailFromName || undefined, replyTo: row.settings.mailReplyTo || undefined,
    };
  });
  if (!message) return;
  try {
    await sendMail(message);
  } catch (error) {
    console.error('Recovery email failed', { recoveryId, error: error instanceof Error ? error.message : String(error) });
  }
}

/**
 * Checks a code. A wrong code returns null *without throwing*, so the attempt counter it increments
 * commits: the caller answers 401 RECOVERY_CODE_INVALID after the transaction. (In AndyStudio the
 * throw rolled the increment back, so the five-attempt limit never took effect.)
 */
export async function verifyRecovery(tx: Tx, input: z.infer<typeof RecoveryVerify>): Promise<{ sessionToken: string; expiresInSeconds: number; bookings: PublicBookingDto[] } | null> {
  const [challenge] = await tx.select().from(publicBookingRecoveries).where(eq(publicBookingRecoveries.id, input.challengeId)).for('update');
  const supplied = /^\d{6}$/.test(input.code) ? codeHash(input.challengeId, input.code) : Buffer.alloc(32);
  const expected = challenge?.codeHash && /^[0-9a-f]{64}$/.test(challenge.codeHash) ? Buffer.from(challenge.codeHash, 'hex') : Buffer.alloc(32, 1);
  const codeMatches = timingSafeEqual(supplied, expected);
  const valid = !!challenge?.customerId && !challenge.verifiedAt && challenge.attempts < 5 && challenge.expiresAt.getTime() > Date.now() && codeMatches;
  if (!valid) {
    if (challenge && challenge.attempts < 5) {
      await tx.update(publicBookingRecoveries).set({ attempts: sql`least(${publicBookingRecoveries.attempts} + 1, 5)` }).where(eq(publicBookingRecoveries.id, challenge.id));
    }
    return null;
  }
  const sessionToken = randomBytes(32).toString('base64url');
  await tx.update(publicBookingRecoveries).set({
    verifiedAt: new Date(), sessionHash: hash(sessionToken), sessionExpiresAt: new Date(Date.now() + SESSION_TTL_MINUTES * 60_000),
  }).where(eq(publicBookingRecoveries.id, challenge.id));
  return { sessionToken, expiresInSeconds: SESSION_TTL_MINUTES * 60, bookings: await recoveredBookings(tx, challenge.customerId!) };
}

async function customerForSession(tx: Tx, token: string): Promise<string> {
  const [row] = await tx.select({ customerId: publicBookingRecoveries.customerId }).from(publicBookingRecoveries).where(and(
    eq(publicBookingRecoveries.sessionHash, hash(token)), isNotNull(publicBookingRecoveries.verifiedAt), gt(publicBookingRecoveries.sessionExpiresAt, new Date()),
  ));
  if (!row?.customerId) throw new HttpError(401, 'RECOVERY_SESSION_INVALID', 'Recovery session expired');
  return row.customerId;
}

export async function listRecovered(tx: Tx, sessionToken: string): Promise<PublicBookingDto[]> {
  return recoveredBookings(tx, await customerForSession(tx, sessionToken));
}

export async function cancelRecoveredBooking(ctx: Ctx, input: z.infer<typeof RecoveryCancel>): Promise<PublicBookingDto> {
  return cancelRecovered(ctx, await customerForSession(ctx.tx, input.sessionToken), input.bookingId, input.reason);
}
