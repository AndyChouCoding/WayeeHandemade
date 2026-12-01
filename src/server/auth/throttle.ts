import { createHash } from 'node:crypto';
import { and, count, gt, inArray, lte, sql, eq } from 'drizzle-orm';
import { withTx } from '../db/client.ts';
import { loginFailures } from '../db/schema.ts';
import { HttpError } from '../errors.ts';

/*
 * Failed sign-ins in PostgreSQL so every function instance shares them. Three counters per failure:
 *   email + IP (max) stops guessing one account from one place,
 *   email (max × 4) slows a distributed attack on one account,
 *   IP (max × 10) stops one client spraying many accounts.
 * Keys are SHA-256 hashes. Reset requests use separate counters (scope `reset`).
 */
export type ThrottleScope = 'login' | 'reset';
const MAX = Number(process.env.LOGIN_MAX_ATTEMPTS ?? 5);
const WINDOW_SECONDS = Number(process.env.LOGIN_WINDOW_MINUTES ?? 15) * 60;

const hashKey = (key: string) => createHash('sha256').update(key).digest('hex');

function keys(email: string, ip: string, scope: ThrottleScope): [string, string, string] {
  const normalized = email.toLowerCase();
  const prefix = scope === 'login' ? '' : `${scope}:`;
  return [`pair:${normalized}|${ip}`, `email:${normalized}`, `ip:${ip}`].map((key) => hashKey(prefix + key)) as [string, string, string];
}

export async function assertLoginAllowed(email: string, ip: string, scope: ThrottleScope = 'login'): Promise<void> {
  const list = keys(email, ip, scope);
  const limits = [MAX, MAX * 4, MAX * 10];
  const since = sql`now() - make_interval(secs => ${WINDOW_SECONDS})`;
  const counts = await withTx((tx) => tx.select({ key: loginFailures.keyHash, n: count() }).from(loginFailures)
    .where(and(inArray(loginFailures.keyHash, list), gt(loginFailures.failedAt, since))).groupBy(loginFailures.keyHash));
  const blocked = list.some((key, i) => (counts.find((c) => c.key === key)?.n ?? 0) >= limits[i]!);
  if (blocked) throw new HttpError(429, 'TOO_MANY_ATTEMPTS', 'Too many failed sign-in attempts; try again later');
}

export async function recordLoginFailure(email: string, ip: string, scope: ThrottleScope = 'login'): Promise<void> {
  const list = keys(email, ip, scope);
  await withTx(async (tx) => {
    await tx.delete(loginFailures).where(lte(loginFailures.failedAt, sql`now() - make_interval(secs => ${WINDOW_SECONDS})`));
    await tx.insert(loginFailures).values(list.map((keyHash) => ({ keyHash })));
  });
}

/** A successful sign-in clears the pair counter; the wider counters keep running out their window. */
export async function clearLoginFailures(email: string, ip: string): Promise<void> {
  const [pair] = keys(email, ip, 'login');
  await withTx((tx) => tx.delete(loginFailures).where(eq(loginFailures.keyHash, pair)));
}
