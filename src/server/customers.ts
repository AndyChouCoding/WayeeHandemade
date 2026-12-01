import { and, count, desc, eq, ilike, inArray, ne, or, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { CUSTOMER_LIMITS, normalizePhone } from '../shared/booking.ts';
import { audit, type Ctx } from './audit.ts';
import { bookings, customers, type Customer } from './db/schema.ts';
import type { Tx } from './db/client.ts';
import { badRequest, conflict, notFound } from './errors.ts';

export type CustomerDto = Customer & { hasBookings: boolean };

const name = z.string().max(CUSTOMER_LIMITS.name.max).regex(/\S/, 'must not be blank');
const phone = z.string().max(40).refine((v) => v.trim() === '' || normalizePhone(v) !== null, 'must be a phone number').nullable();
const email = z.union([z.email().max(CUSTOMER_LIMITS.email.max), z.literal('')]).nullable();
// Bookings (public and admin) accept what people type: an unusable phone is dropped, as before.
export const NewCustomer = z.object({ name, phone: z.string().max(40).nullable().optional(), email: email.optional() });
export const CreateCustomer = z.strictObject({ name, phone: phone.optional(), email: email.optional(), note: z.string().max(CUSTOMER_LIMITS.note.max).optional() });
export const UpdateCustomer = CreateCustomer.partial();
export const ListCustomers = z.object({
  q: z.string().max(100).optional(),
  status: z.enum(['active', 'inactive', 'all']).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
  offset: z.coerce.number().int().min(0).optional(),
});
export const SetCustomerActive = z.strictObject({ active: z.boolean() });

/** `%` and `_` typed by a person are literal characters, not wildcards. */
const likeEscape = (value: string) => value.replace(/[\\%_]/g, (c) => `\\${c}`);
const cleanPhone = (value: string | null | undefined) => (value && value.trim() ? normalizePhone(value) : null);

export async function listCustomers(tx: Tx, { q, status = 'all', limit = 50, offset = 0 }: z.infer<typeof ListCustomers>): Promise<{ items: CustomerDto[]; total: number }> {
  const conditions: SQL[] = [];
  if (status !== 'all') conditions.push(eq(customers.active, status === 'active'));
  const term = q?.trim();
  if (term) {
    const pattern = `%${likeEscape(term)}%`;
    const digits = term.replace(/[\s\-().]/g, '');
    conditions.push(or(ilike(customers.name, pattern), ilike(customers.email, pattern), /^\+?\d+$/.test(digits) ? ilike(customers.phone, `%${likeEscape(digits)}%`) : undefined)!);
  }
  const where = conditions.length ? and(...conditions) : undefined;
  const rows = await tx.select().from(customers).where(where).orderBy(desc(customers.createdAt), desc(customers.id)).limit(limit).offset(offset);
  const used = rows.length ? await tx.select({ customerId: bookings.customerId }).from(bookings).where(inArray(bookings.customerId, rows.map((r) => r.id))) : [];
  const usedIds = new Set(used.map((r) => r.customerId));
  const [total] = await tx.select({ n: count() }).from(customers).where(where);
  return { items: rows.map((row) => ({ ...row, hasBookings: usedIds.has(row.id) })), total: total?.n ?? 0 };
}

async function find(tx: Tx, id: string, forUpdate = false): Promise<Customer> {
  const query = tx.select().from(customers).where(eq(customers.id, id));
  const [row] = forUpdate ? await query.for('update') : await query;
  if (!row) throw notFound('Customer not found');
  return row;
}

async function hasBookings(tx: Tx, id: string): Promise<boolean> {
  const [row] = await tx.select({ id: bookings.id }).from(bookings).where(eq(bookings.customerId, id)).limit(1);
  return row !== undefined;
}

export async function getCustomer(tx: Tx, id: string): Promise<CustomerDto> {
  const row = await find(tx, id);
  return { ...row, hasBookings: await hasBookings(tx, id) };
}

/** A friendlier 409 than the unique index's: which field, and who already has it. */
async function assertUnique(tx: Tx, { phone, email }: { phone: string | null; email: string | null }, exceptId?: string): Promise<void> {
  for (const [field, condition] of [
    ['phone', phone ? eq(customers.phone, phone) : undefined],
    ['email', email ? sql`lower(${customers.email}) = lower(${email})` : undefined],
  ] as const) {
    if (!condition) continue;
    const [existing] = await tx.select({ id: customers.id }).from(customers).where(and(condition, exceptId ? ne(customers.id, exceptId) : undefined));
    if (existing) throw conflict('CUSTOMER_EXISTS', `Another customer has this ${field}`, { field, existingId: existing.id });
  }
}

export async function createCustomer(ctx: Ctx, input: z.infer<typeof CreateCustomer>): Promise<CustomerDto> {
  const values = { name: input.name.trim(), phone: cleanPhone(input.phone), email: input.email?.trim() || null, note: input.note?.trim() ?? '' };
  if (!values.phone && !values.email) throw badRequest('A customer needs a phone number or an email');
  await assertUnique(ctx.tx, values);
  const [row] = await ctx.tx.insert(customers).values(values).returning();
  // Personal data stays out of the audit log: the id is enough to look the customer up.
  await audit(ctx, 'customer.created', { type: 'customer', id: row!.id });
  return { ...row!, hasBookings: false };
}

export async function updateCustomer(ctx: Ctx, id: string, input: z.infer<typeof UpdateCustomer>): Promise<CustomerDto> {
  const before = await find(ctx.tx, id, true);
  const next = {
    name: input.name !== undefined ? input.name.trim() : before.name,
    phone: input.phone === undefined ? before.phone : cleanPhone(input.phone),
    email: input.email === undefined ? before.email : input.email?.trim() || null,
    note: input.note !== undefined ? input.note.trim() : before.note,
  };
  if (!next.phone && !next.email) throw badRequest('A customer needs a phone number or an email');
  const changed = (Object.keys(next) as (keyof typeof next)[]).filter((field) => next[field] !== before[field]);
  if (changed.length === 0) return getCustomer(ctx.tx, id);
  await assertUnique(ctx.tx, next, id);
  await ctx.tx.update(customers).set(next).where(eq(customers.id, id));
  await audit(ctx, 'customer.updated', { type: 'customer', id }, { fields: changed });
  return getCustomer(ctx.tx, id);
}

/**
 * The customer a booking is for: the one with this phone, else the one with this email, else a new
 * one. A returning customer keeps their name; a missing phone or email is filled in when no one else has it.
 */
export async function findOrCreateCustomer(ctx: Ctx, input: z.infer<typeof NewCustomer>): Promise<string> {
  const phone = cleanPhone(input.phone);
  const email = input.email?.trim() || null;
  if (!phone && !email) throw badRequest('A customer needs a phone number or an email');
  const match = async (condition: SQL) => (await ctx.tx.select().from(customers).where(condition).for('update'))[0];
  const existing = (phone && (await match(eq(customers.phone, phone)))) || (email && (await match(sql`lower(${customers.email}) = lower(${email})`)));
  if (!existing) return (await createCustomer(ctx, { name: input.name, phone, email })).id;
  if (!existing.active) throw conflict('BOOKING_UNAVAILABLE', 'Unable to complete this booking');
  const fill: Partial<Pick<Customer, 'phone' | 'email'>> = {};
  if (!existing.phone && phone && !(await match(eq(customers.phone, phone)))) fill.phone = phone;
  if (!existing.email && email && !(await match(sql`lower(${customers.email}) = lower(${email})`))) fill.email = email;
  if (Object.keys(fill).length) {
    await ctx.tx.update(customers).set(fill).where(eq(customers.id, existing.id));
    await audit(ctx, 'customer.updated', { type: 'customer', id: existing.id }, { fields: Object.keys(fill) });
  }
  return existing.id;
}

export async function deleteCustomer(ctx: Ctx, id: string): Promise<void> {
  await find(ctx.tx, id, true);
  if (await hasBookings(ctx.tx, id)) throw conflict('IN_USE', 'This customer has booking history and cannot be deleted');
  await ctx.tx.delete(customers).where(eq(customers.id, id));
  await audit(ctx, 'customer.deleted', { type: 'customer', id });
}

export async function setCustomerActive(ctx: Ctx, id: string, active: boolean): Promise<CustomerDto> {
  const before = await find(ctx.tx, id, true);
  if (before.active !== active) {
    await ctx.tx.update(customers).set({ active }).where(eq(customers.id, id));
    await audit(ctx, active ? 'customer.enabled' : 'customer.disabled', { type: 'customer', id });
  }
  return getCustomer(ctx.tx, id);
}
