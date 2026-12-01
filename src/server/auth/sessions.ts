import { createHash, randomBytes } from 'node:crypto';
import { and, eq, gt, lte } from 'drizzle-orm';
import type { Role } from '../../shared/rbac.ts';
import { sessions, users } from '../db/schema.ts';
import type { Tx } from '../db/client.ts';

/*
 * Admin sessions: an opaque random token in an HttpOnly cookie, stored only as its SHA-256. This
 * replaces AndyStudio's JWT + refresh-token pair; one origin needs no bearer tokens.
 */

export const SESSION_COOKIE = 'wayee_admin';
const TTL_DAYS = Number(process.env.SESSION_TTL_DAYS ?? 14);
const hash = (token: string) => createHash('sha256').update(token).digest('hex');

export type SessionUser = { id: string; email: string; name: string; role: Role };

export async function createSession(tx: Tx, userId: string): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + TTL_DAYS * 86_400_000);
  await tx.insert(sessions).values({ userId, tokenHash: hash(token), expiresAt });
  return { token, expiresAt };
}

/** The active user behind a session token, or null. */
export async function userForSession(tx: Tx, token: string | undefined): Promise<SessionUser | null> {
  if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const [row] = await tx.select({ id: users.id, email: users.email, name: users.name, role: users.role, status: users.status })
    .from(sessions).innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.tokenHash, hash(token)), gt(sessions.expiresAt, new Date())));
  if (!row || row.status !== 'active') return null;
  return { id: row.id, email: row.email, name: row.name, role: row.role };
}

export async function deleteSession(tx: Tx, token: string | undefined): Promise<void> {
  if (token) await tx.delete(sessions).where(eq(sessions.tokenHash, hash(token)));
}

export async function deleteUserSessions(tx: Tx, userId: string): Promise<void> {
  await tx.delete(sessions).where(eq(sessions.userId, userId));
}

export async function purgeExpiredSessions(tx: Tx): Promise<number> {
  const rows = await tx.delete(sessions).where(lte(sessions.expiresAt, new Date())).returning({ id: sessions.id });
  return rows.length;
}

/** Set-Cookie value. Secure unless COOKIE_SECURE=false (plain-http local development). */
export function sessionCookie(token: string, expiresAt: Date | null): string {
  const secure = process.env.COOKIE_SECURE === 'false' ? '' : '; Secure';
  const expiry = expiresAt ? `; Expires=${expiresAt.toUTCString()}` : '; Max-Age=0';
  return `${SESSION_COOKIE}=${expiresAt ? token : ''}; Path=/api/admin; HttpOnly; SameSite=Strict${secure}${expiry}`;
}

export function readSessionCookie(request: Request): string | undefined {
  const header = request.headers.get('cookie') ?? '';
  for (const part of header.split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === SESSION_COOKIE) return rest.join('=');
  }
  return undefined;
}
