import { createHash, randomBytes } from 'node:crypto';
import { and, asc, eq, gt, lte, sql } from 'drizzle-orm';
import { z } from 'zod';
import { canManageRole, ROLES, type Role } from '../../shared/rbac.ts';
import { audit, type Ctx } from '../audit.ts';
import { withTx } from '../db/client.ts';
import { passwordResetTokens, studio, users } from '../db/schema.ts';
import type { Tx } from '../db/client.ts';
import { badRequest, conflict, forbidden, HttpError, notFound } from '../errors.ts';
import { mailConfigured, sendMail } from '../mail/mailer.ts';
import { passwordResetMail } from '../mail/password-reset-mail.ts';
import { burnPasswordCheck, hashPassword, verifyPassword } from './password.ts';
import { deleteUserSessions, type SessionUser } from './sessions.ts';
import { assertLoginAllowed, clearLoginFailures, recordLoginFailure } from './throttle.ts';

const RESET_TTL_MINUTES = 30;
const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex');
const password = z.string().min(8).max(200);
/** Passwords people choose themselves (reset, change): 12+ characters, as in the AndyStudio API. */
const newPassword = z.string().min(12).max(200);

export const Login = z.object({ email: z.string().max(254), password: z.string().max(200) });
export const ForgotPassword = z.object({ email: z.string().max(254) });
export const ResetPassword = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/), password: newPassword });
export const ChangePassword = z.strictObject({ currentPassword: z.string().max(200), newPassword });
export const AddMember = z.strictObject({
  email: z.email().max(254), name: z.string().trim().min(1).max(100), role: z.enum(ROLES), password: password.optional(),
});
export const UpdateMember = z.strictObject({ role: z.enum(ROLES) });

const unauthorized = () => new HttpError(401, 'INVALID_CREDENTIALS', 'Incorrect email or password');

/** Checks credentials with throttling; unknown emails cost the same time as wrong passwords. */
export async function authenticate(email: string, plain: string, ip: string): Promise<SessionUser> {
  await assertLoginAllowed(email, ip);
  const [user] = await withTx((tx) => tx.select().from(users).where(sql`lower(${users.email}) = lower(${email})`));
  const ok = user ? await verifyPassword(user.passwordHash, plain) : (await burnPasswordCheck(plain), false);
  if (!user || !ok || user.status !== 'active') {
    await recordLoginFailure(email, ip);
    throw unauthorized();
  }
  await clearLoginFailures(email, ip);
  return { id: user.id, email: user.email, name: user.name, role: user.role };
}

/** Always succeeds outwardly; mails a link only when the account exists. Returns the mail job, if any. */
export async function requestPasswordReset(email: string, ip: string, siteUrl: string | undefined): Promise<(() => Promise<void>) | null> {
  await assertLoginAllowed(email, ip, 'reset');
  await recordLoginFailure(email, ip, 'reset');
  if (!siteUrl || !mailConfigured()) return null;
  const token = randomBytes(32).toString('base64url');
  const recipient = await withTx(async (tx) => {
    const [user] = await tx.select().from(users).where(and(sql`lower(${users.email}) = lower(${email})`, eq(users.status, 'active')));
    if (!user) return null;
    await tx.insert(passwordResetTokens).values({ userId: user.id, tokenHash: tokenHash(token), expiresAt: new Date(Date.now() + RESET_TTL_MINUTES * 60_000) })
      .onConflictDoUpdate({ target: passwordResetTokens.userId, set: { tokenHash: tokenHash(token), expiresAt: new Date(Date.now() + RESET_TTL_MINUTES * 60_000), createdAt: new Date() } });
    const [settings] = await tx.select({ name: studio.name, fromName: studio.mailFromName }).from(studio);
    return { user, settings: settings! };
  });
  if (!recipient) return null;
  const link = `${siteUrl.replace(/\/$/, '')}/admin/reset-password#token=${token}`;
  return async () => {
    try {
      await sendMail({ ...passwordResetMail(recipient.user, link, RESET_TTL_MINUTES, recipient.settings.name), fromName: recipient.settings.fromName || undefined });
    } catch (error) {
      console.error('Password reset email failed', { userId: recipient.user.id, error: error instanceof Error ? error.message : String(error) });
    }
  };
}

/** Sets the new password, invalidates the link and signs the user out everywhere. */
export async function resetPassword(token: string, plain: string): Promise<void> {
  const invalid = () => badRequest('This reset link is invalid or has expired', 'RESET_LINK_INVALID');
  const [pending] = await withTx((tx) => tx.select({ userId: passwordResetTokens.userId }).from(passwordResetTokens)
    .where(and(eq(passwordResetTokens.tokenHash, tokenHash(token)), gt(passwordResetTokens.expiresAt, new Date()))));
  if (!pending) throw invalid();
  const passwordHash = await hashPassword(plain);
  await withTx(async (tx) => {
    const [used] = await tx.delete(passwordResetTokens)
      .where(and(eq(passwordResetTokens.tokenHash, tokenHash(token)), gt(passwordResetTokens.expiresAt, new Date())))
      .returning({ userId: passwordResetTokens.userId });
    if (!used) throw invalid();
    const [user] = await tx.update(users).set({ passwordHash }).where(and(eq(users.id, used.userId), eq(users.status, 'active'))).returning({ id: users.id });
    if (!user) throw invalid();
    await deleteUserSessions(tx, user.id);
    await audit({ tx, userId: user.id }, 'user.password_reset', { type: 'user', id: user.id });
  });
}

export async function purgeExpiredResetTokens(tx: Tx): Promise<number> {
  return (await tx.delete(passwordResetTokens).where(lte(passwordResetTokens.expiresAt, new Date())).returning({ id: passwordResetTokens.id })).length;
}

export async function changePassword(ctx: Ctx & { userId: string }, input: z.infer<typeof ChangePassword>): Promise<void> {
  const [user] = await ctx.tx.select().from(users).where(eq(users.id, ctx.userId)).for('update');
  if (!user || !(await verifyPassword(user.passwordHash, input.currentPassword))) throw badRequest('The current password is incorrect', 'INVALID_CREDENTIALS');
  await ctx.tx.update(users).set({ passwordHash: await hashPassword(input.newPassword) }).where(eq(users.id, ctx.userId));
  await audit(ctx, 'user.password_changed', { type: 'user', id: ctx.userId });
}

/* --------------------------------- members --------------------------------- */

export type MemberDto = { id: string; userId: string; email: string; name: string; role: Role; createdAt: Date };
const memberColumns = { id: users.id, userId: users.id, email: users.email, name: users.name, role: users.role, createdAt: users.createdAt };

export function listMembers(tx: Tx): Promise<MemberDto[]> {
  return tx.select(memberColumns).from(users).orderBy(asc(users.createdAt));
}

async function getMember(tx: Tx, id: string): Promise<MemberDto> {
  const [member] = await tx.select(memberColumns).from(users).where(eq(users.id, id));
  if (!member) throw notFound('Member not found');
  return member;
}

const assertCanManage = (actor: Role, target: Role) => {
  if (!canManageRole(actor, target)) throw forbidden(`A ${actor} cannot manage the ${target} role`);
};

/** Adds an admin account. Unlike the multi-tenant platform, accounts exist only here, so a password is required. */
export async function addMember(ctx: Ctx, actor: SessionUser, input: z.infer<typeof AddMember>): Promise<MemberDto> {
  assertCanManage(actor.role, input.role);
  if (!input.password) throw badRequest('password is required for a new account');
  const [existing] = await ctx.tx.select({ id: users.id }).from(users).where(sql`lower(${users.email}) = lower(${input.email})`);
  if (existing) throw conflict(undefined, 'This user is already a member');
  const [created] = await ctx.tx.insert(users).values({
    email: input.email.toLowerCase(), name: input.name, role: input.role, passwordHash: await hashPassword(input.password),
  }).returning({ id: users.id });
  await audit(ctx, 'member.added', { type: 'user', id: created!.id }, { role: input.role });
  return getMember(ctx.tx, created!.id);
}

export async function changeRole(ctx: Ctx, actor: SessionUser, id: string, role: Role): Promise<MemberDto> {
  const member = await getMember(ctx.tx, id);
  if (member.id === actor.id) throw forbidden('You cannot change or remove your own membership');
  assertCanManage(actor.role, member.role);
  assertCanManage(actor.role, role);
  if (member.role === role) return member;
  await ctx.tx.update(users).set({ role }).where(eq(users.id, id));
  await audit(ctx, 'member.role_changed', { type: 'user', id }, { from: member.role, to: role });
  return { ...member, role };
}

export async function removeMember(ctx: Ctx, actor: SessionUser, id: string): Promise<void> {
  const member = await getMember(ctx.tx, id);
  if (member.id === actor.id) throw forbidden('You cannot change or remove your own membership');
  assertCanManage(actor.role, member.role);
  await ctx.tx.delete(users).where(eq(users.id, id));
  await audit(ctx, 'member.removed', { type: 'user', id }, { role: member.role });
}

/** `npm run admin:create`: the first owner (or a password reset for an existing account). */
export async function upsertOwner(tx: Tx, input: { email: string; name: string; password: string }): Promise<'created' | 'updated'> {
  const passwordHash = await hashPassword(input.password);
  const [existing] = await tx.select().from(users).where(sql`lower(${users.email}) = lower(${input.email})`);
  if (existing) {
    await tx.update(users).set({ passwordHash, name: input.name, status: 'active' }).where(eq(users.id, existing.id));
    await deleteUserSessions(tx, existing.id);
    return 'updated';
  }
  const [owner] = await tx.select({ id: users.id }).from(users).where(eq(users.role, 'owner'));
  await tx.insert(users).values({ email: input.email.toLowerCase(), name: input.name, passwordHash, role: owner ? 'admin' : 'owner' });
  return 'created';
}
