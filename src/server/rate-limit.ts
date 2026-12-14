import { createHash } from 'node:crypto';
import { and, count, eq, inArray, lte, sql } from 'drizzle-orm';
import { withTx } from './db/client.ts';
import { publicRateHits } from './db/schema.ts';
import { HttpError } from './errors.ts';

/** Limits of the public booking API (same numbers as the AndyStudio platform). */
export const PUBLIC_LIMITS = {
  booking: { perIp: 10, perStudio: 300, windowSeconds: 3600 },
  manage: { perIp: 30, perStudio: 1000, windowSeconds: 3600 },
  recovery: { perIp: 60, perStudio: 1000, windowSeconds: 3600 },
} as const;
export type RateAction = keyof typeof PUBLIC_LIMITS;

const hash = (value: string) => createHash('sha256').update(value).digest('hex');

/**
 * Counts a request in public_rate_hits, in its own transaction so failed requests (a wrong token, a
 * taken slot) count too. 429 RATE_LIMITED once the per-IP or studio-wide limit is reached.
 */
export async function consumeRateLimit(action: RateAction, ip: string): Promise<void> {
  const limit = PUBLIC_LIMITS[action];
  const keys = { ip: hash(`ip:${ip}`), studio: hash('studio') };
  const blocked = await withTx(async (tx) => {
    const window = sql`now() - make_interval(secs => ${limit.windowSeconds})`;
    await tx.delete(publicRateHits).where(and(eq(publicRateHits.action, action), lte(publicRateHits.createdAt, window)));
    const counts = await tx.select({ key: publicRateHits.keyHash, n: count() }).from(publicRateHits)
      .where(and(eq(publicRateHits.action, action), inArray(publicRateHits.keyHash, [keys.ip, keys.studio])))
      .groupBy(publicRateHits.keyHash);
    const used = (key: string) => counts.find((c) => c.key === key)?.n ?? 0;
    if (used(keys.ip) >= limit.perIp || used(keys.studio) >= limit.perStudio) return true;
    await tx.insert(publicRateHits).values([keys.ip, keys.studio].map((keyHash) => ({ action, keyHash })));
    return false;
  });
  if (blocked) throw new HttpError(429, 'RATE_LIMITED', 'Too many requests, try again later');
}
