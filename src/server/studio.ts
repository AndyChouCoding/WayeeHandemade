import { count, eq } from 'drizzle-orm';
import { z } from 'zod';
import { BOOKING_RULE_LIMITS, CURRENCY_CODES, isStorefrontUrl, isTimeZone, SLOT_INTERVALS, type Currency, type SlotInterval, type StudioSettings } from '../shared/settings.ts';
import { audit, type Ctx } from './audit.ts';
import { services, studio, type StudioRow } from './db/schema.ts';
import type { Tx } from './db/client.ts';
import { conflict } from './errors.ts';

export type SettingsDto = StudioSettings & { updatedAt: Date };
export type StudioDto = { name: string; createdAt: Date };

const noControl = /^[^\p{Cc}]*$/u;
const email = z.string().max(254).regex(noControl).refine((v) => v === '' || z.email().safeParse(v).success, 'must be an email or empty');
const { minLeadMinutes, maxAdvanceDays, cancelCutoffMinutes } = BOOKING_RULE_LIMITS;

export const UpdateSettings = z.strictObject({
  timezone: z.string().refine(isTimeZone, 'must be an IANA time zone such as Asia/Taipei').optional(),
  currency: z.enum(CURRENCY_CODES as [Currency, ...Currency[]]).optional(),
  minLeadMinutes: z.int().min(minLeadMinutes.min).max(minLeadMinutes.max).optional(),
  maxAdvanceDays: z.int().min(maxAdvanceDays.min).max(maxAdvanceDays.max).optional(),
  cancelCutoffMinutes: z.int().min(cancelCutoffMinutes.min).max(cancelCutoffMinutes.max).optional(),
  slotIntervalMinutes: z.union(SLOT_INTERVALS.map((n) => z.literal(n)) as unknown as [z.ZodLiteral<SlotInterval>, ...z.ZodLiteral<SlotInterval>[]]).optional(),
  requireConfirmation: z.boolean().optional(),
  bookingNotificationsEnabled: z.boolean().optional(),
  bookingAdminNotificationsEnabled: z.boolean().optional(),
  bookingAdminNotificationEmail: email.optional(),
  mailFromName: z.string().max(100).regex(noControl).optional(),
  mailReplyTo: email.optional(),
  storefrontUrl: z.string().refine(isStorefrontUrl, 'must be an https:// origin without a path, or empty').optional(),
  classCapacity: z.int().min(1).max(200).optional(),
});
export type UpdateSettingsInput = z.infer<typeof UpdateSettings>;

const FIELDS = Object.keys(UpdateSettings.shape) as (keyof UpdateSettingsInput)[];

function toDto(row: StudioRow): SettingsDto {
  return {
    timezone: row.timezone,
    currency: row.currency as Currency,
    minLeadMinutes: row.minLeadMinutes,
    maxAdvanceDays: row.maxAdvanceDays,
    cancelCutoffMinutes: row.cancelCutoffMinutes,
    slotIntervalMinutes: row.slotIntervalMinutes as SlotInterval,
    requireConfirmation: row.requireConfirmation,
    bookingNotificationsEnabled: row.bookingNotificationsEnabled,
    bookingAdminNotificationsEnabled: row.bookingAdminNotificationsEnabled,
    bookingAdminNotificationEmail: row.bookingAdminNotificationEmail,
    mailFromName: row.mailFromName,
    mailReplyTo: row.mailReplyTo,
    storefrontUrl: row.storefrontUrl,
    classCapacity: row.classCapacity,
    updatedAt: row.updatedAt,
  };
}

async function row(tx: Tx, forUpdate = false): Promise<StudioRow> {
  const query = tx.select().from(studio).where(eq(studio.id, 1));
  const [found] = forUpdate ? await query.for('update') : await query;
  if (!found) throw new Error('The studio row is missing: run npm run db:migrate');
  return found;
}

export async function getStudioRow(tx: Tx): Promise<StudioRow> {
  return row(tx);
}

export async function getSettings(tx: Tx): Promise<SettingsDto> {
  return toDto(await row(tx));
}

/** Changes the given fields and records each change (from → to) in the audit log. */
export async function updateSettings(ctx: Ctx, input: UpdateSettingsInput): Promise<SettingsDto> {
  const before = await row(ctx.tx, true);
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const field of FIELDS) {
    const to = input[field];
    if (to !== undefined && to !== before[field]) changes[field] = { from: before[field], to };
  }
  if (Object.keys(changes).length === 0) return toDto(before);
  if (changes.currency) {
    // Prices are stored in the currency's minor unit, so the currency cannot change under them.
    const [priced] = await ctx.tx.select({ n: count() }).from(services);
    if (priced && priced.n > 0) throw conflict('CURRENCY_IN_USE', 'The currency cannot change while services have prices in it; delete the services first');
  }
  const values = Object.fromEntries(Object.entries(changes).map(([field, { to }]) => [field, to]));
  const [after] = await ctx.tx.update(studio).set(values).where(eq(studio.id, 1)).returning();
  await audit(ctx, 'settings.updated', { type: 'studio', id: '1' }, { changes });
  return toDto(after!);
}

export const RenameStudio = z.strictObject({ name: z.string().trim().min(1).max(100) });

export async function getStudio(tx: Tx): Promise<StudioDto> {
  const found = await row(tx);
  return { name: found.name, createdAt: found.createdAt };
}

export async function renameStudio(ctx: Ctx, name: string): Promise<StudioDto> {
  const before = await row(ctx.tx, true);
  if (before.name !== name) {
    await ctx.tx.update(studio).set({ name }).where(eq(studio.id, 1));
    await audit(ctx, 'studio.renamed', { type: 'studio', id: '1' }, { from: before.name, to: name });
  }
  return getStudio(ctx.tx);
}
