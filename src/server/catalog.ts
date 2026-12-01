import { and, asc, eq, inArray, max } from 'drizzle-orm';
import { z } from 'zod';
import { SERVICE_LIMITS, STAFF_LIMITS } from '../shared/booking.ts';
import type { Currency } from '../shared/settings.ts';
import { audit, type Ctx } from './audit.ts';
import { services, staff, staffServices, studio, users, type Service, type Staff } from './db/schema.ts';
import type { Tx } from './db/client.ts';
import { badRequest, conflict, notFound } from './errors.ts';

/* Services and staff: what the studio offers and who provides it (AndyStudio services/staff modules). */

const nonBlank = (max: number) => z.string().max(max).regex(/\S/, 'must not be blank');
const { name, description, durationMin, bufferMin, priceAmount } = SERVICE_LIMITS;

const serviceFields = {
  name: nonBlank(name.max),
  description: z.string().max(description.max),
  durationMin: z.int().min(durationMin.min).max(durationMin.max),
  bufferBeforeMin: z.int().min(bufferMin.min).max(bufferMin.max),
  bufferAfterMin: z.int().min(bufferMin.min).max(bufferMin.max),
  priceAmount: z.int().min(priceAmount.min).max(priceAmount.max),
  active: z.boolean(),
};
export const CreateService = z.strictObject({
  ...serviceFields,
  description: serviceFields.description.optional(),
  bufferBeforeMin: serviceFields.bufferBeforeMin.optional(),
  bufferAfterMin: serviceFields.bufferAfterMin.optional(),
  priceAmount: serviceFields.priceAmount.optional(),
  active: serviceFields.active.optional(),
});
export const UpdateService = z.strictObject(serviceFields).partial();
export const Reorder = z.strictObject({ ids: z.array(z.uuid()).max(500) });

export type ServiceDto = Omit<Service, never> & { currency: Currency };
export type StaffDto = Staff & { serviceIds: string[] };

const toService = (row: Service): ServiceDto => ({ ...row, currency: row.currency as Currency });

export async function listServices(tx: Tx): Promise<ServiceDto[]> {
  const rows = await tx.select().from(services).orderBy(asc(services.sortOrder), asc(services.createdAt));
  return rows.map(toService);
}

async function findService(tx: Tx, id: string, forUpdate = false): Promise<Service> {
  const query = tx.select().from(services).where(eq(services.id, id));
  const [row] = forUpdate ? await query.for('update') : await query;
  if (!row) throw notFound('Service not found');
  return row;
}

export async function getService(tx: Tx, id: string): Promise<ServiceDto> {
  return toService(await findService(tx, id));
}

/** Adds a service at the end of the list, priced in the studio's currency. */
export async function createService(ctx: Ctx, input: z.infer<typeof CreateService>): Promise<ServiceDto> {
  const [settings] = await ctx.tx.select({ currency: studio.currency }).from(studio);
  const [last] = await ctx.tx.select({ n: max(services.sortOrder) }).from(services);
  const [row] = await ctx.tx.insert(services).values({
    name: input.name.trim(),
    description: input.description?.trim() ?? '',
    durationMin: input.durationMin,
    bufferBeforeMin: input.bufferBeforeMin ?? 0,
    bufferAfterMin: input.bufferAfterMin ?? 0,
    priceAmount: input.priceAmount ?? 0,
    currency: settings!.currency,
    active: input.active ?? true,
    sortOrder: (last?.n ?? -1) + 1,
  }).returning();
  await audit(ctx, 'service.created', { type: 'service', id: row!.id }, { name: row!.name });
  return toService(row!);
}

export async function updateService(ctx: Ctx, id: string, input: z.infer<typeof UpdateService>): Promise<ServiceDto> {
  const before = await findService(ctx.tx, id, true);
  const values: Record<string, unknown> = {};
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const [field, raw] of Object.entries(input) as [keyof typeof serviceFields, unknown][]) {
    const to = typeof raw === 'string' ? raw.trim() : raw;
    if (to === undefined || to === before[field]) continue;
    values[field] = to;
    // Descriptions can be long; record that it changed, not the text.
    changes[field] = field === 'description' ? { from: '…', to: '…' } : { from: before[field], to };
  }
  if (Object.keys(values).length === 0) return toService(before);
  const [row] = await ctx.tx.update(services).set(values).where(eq(services.id, id)).returning();
  await audit(ctx, 'service.updated', { type: 'service', id }, { name: row!.name, changes });
  return toService(row!);
}

export async function deleteService(ctx: Ctx, id: string): Promise<void> {
  const service = await findService(ctx.tx, id, true);
  await ctx.tx.delete(services).where(eq(services.id, id));
  await audit(ctx, 'service.deleted', { type: 'service', id }, { name: service.name });
}

async function reorder(tx: Tx, table: typeof services | typeof staff, ids: string[], label: string): Promise<void> {
  const current = await tx.select({ id: table.id }).from(table).for('update');
  const known = new Set(current.map((s) => s.id));
  if (ids.length !== known.size || new Set(ids).size !== ids.length || ids.some((id) => !known.has(id))) {
    throw badRequest(`ids must list every ${label} exactly once`);
  }
  for (const [index, id] of ids.entries()) await tx.update(table).set({ sortOrder: index }).where(eq(table.id, id));
}

export async function reorderServices(ctx: Ctx, ids: string[]): Promise<ServiceDto[]> {
  await reorder(ctx.tx, services, ids, 'service');
  await audit(ctx, 'service.reordered', undefined, { ids });
  return listServices(ctx.tx);
}

/* ---------------------------------- staff ---------------------------------- */

const staffFields = {
  displayName: nonBlank(STAFF_LIMITS.displayName.max),
  title: z.string().max(STAFF_LIMITS.title.max),
  userId: z.uuid().nullable(),
  active: z.boolean(),
  serviceIds: z.array(z.uuid()).max(200).refine((ids) => new Set(ids).size === ids.length, 'must not repeat a service'),
};
export const CreateStaff = z.strictObject({
  displayName: staffFields.displayName,
  title: staffFields.title.optional(),
  userId: staffFields.userId.optional(),
  active: staffFields.active.optional(),
  serviceIds: staffFields.serviceIds.optional(),
});
export const UpdateStaff = z.strictObject(staffFields).partial();

async function serviceIdsOf(tx: Tx, staffIds: string[]): Promise<{ staffId: string; serviceId: string }[]> {
  if (staffIds.length === 0) return [];
  return tx.select({ staffId: staffServices.staffId, serviceId: staffServices.serviceId })
    .from(staffServices)
    .innerJoin(services, eq(services.id, staffServices.serviceId))
    .where(inArray(staffServices.staffId, staffIds))
    .orderBy(asc(services.sortOrder));
}

export async function listStaff(tx: Tx): Promise<StaffDto[]> {
  const rows = await tx.select().from(staff).orderBy(asc(staff.sortOrder), asc(staff.createdAt));
  const links = await serviceIdsOf(tx, rows.map((r) => r.id));
  return rows.map((row) => ({ ...row, serviceIds: links.filter((l) => l.staffId === row.id).map((l) => l.serviceId) }));
}

async function findStaff(tx: Tx, id: string, forUpdate = false): Promise<Staff> {
  const query = tx.select().from(staff).where(eq(staff.id, id));
  const [row] = forUpdate ? await query.for('update') : await query;
  if (!row) throw notFound('Staff not found');
  return row;
}

export async function getStaff(tx: Tx, id: string): Promise<StaffDto> {
  const row = await findStaff(tx, id);
  return { ...row, serviceIds: (await serviceIdsOf(tx, [id])).map((l) => l.serviceId) };
}

async function assertServices(tx: Tx, ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const found = await tx.select({ id: services.id }).from(services).where(inArray(services.id, ids));
  if (found.length !== ids.length) throw badRequest('serviceIds contains an unknown service');
}

async function assertLinkableUser(tx: Tx, userId: string): Promise<void> {
  const [user] = await tx.select({ id: users.id }).from(users).where(eq(users.id, userId));
  if (!user) throw badRequest('userId is not an admin account');
  const [linked] = await tx.select({ id: staff.id }).from(staff).where(eq(staff.userId, userId));
  if (linked) throw conflict(undefined, 'This account is already linked to another staff record');
}

export async function createStaff(ctx: Ctx, input: z.infer<typeof CreateStaff>): Promise<StaffDto> {
  if (input.userId) await assertLinkableUser(ctx.tx, input.userId);
  const serviceIds = input.serviceIds ?? [];
  await assertServices(ctx.tx, serviceIds);
  const [last] = await ctx.tx.select({ n: max(staff.sortOrder) }).from(staff);
  const [row] = await ctx.tx.insert(staff).values({
    displayName: input.displayName.trim(),
    title: input.title?.trim() ?? '',
    userId: input.userId ?? null,
    active: input.active ?? true,
    sortOrder: (last?.n ?? -1) + 1,
  }).returning();
  if (serviceIds.length) await ctx.tx.insert(staffServices).values(serviceIds.map((serviceId) => ({ staffId: row!.id, serviceId })));
  await audit(ctx, 'staff.created', { type: 'staff', id: row!.id }, { displayName: row!.displayName, serviceIds });
  return getStaff(ctx.tx, row!.id);
}

const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((id) => b.includes(id));

export async function updateStaff(ctx: Ctx, id: string, input: z.infer<typeof UpdateStaff>): Promise<StaffDto> {
  const before = await findStaff(ctx.tx, id, true);
  const values: Record<string, unknown> = {};
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const field of ['displayName', 'title', 'userId', 'active'] as const) {
    const raw = input[field];
    const to = typeof raw === 'string' && field !== 'userId' ? raw.trim() : raw;
    if (to === undefined || to === before[field]) continue;
    values[field] = to;
    changes[field] = { from: before[field], to };
  }
  if (typeof values.userId === 'string') await assertLinkableUser(ctx.tx, values.userId);
  const current = (await serviceIdsOf(ctx.tx, [id])).map((l) => l.serviceId);
  if (input.serviceIds && !sameSet(input.serviceIds, current)) {
    await assertServices(ctx.tx, input.serviceIds);
    await ctx.tx.delete(staffServices).where(eq(staffServices.staffId, id));
    if (input.serviceIds.length) await ctx.tx.insert(staffServices).values(input.serviceIds.map((serviceId) => ({ staffId: id, serviceId })));
    changes.serviceIds = { from: current, to: input.serviceIds };
  }
  if (Object.keys(changes).length === 0) return getStaff(ctx.tx, id);
  if (Object.keys(values).length) await ctx.tx.update(staff).set(values).where(eq(staff.id, id));
  await audit(ctx, 'staff.updated', { type: 'staff', id }, { displayName: (values.displayName as string | undefined) ?? before.displayName, changes });
  return getStaff(ctx.tx, id);
}

export async function deleteStaff(ctx: Ctx, id: string): Promise<void> {
  const row = await findStaff(ctx.tx, id, true);
  await ctx.tx.delete(staff).where(eq(staff.id, id));
  await audit(ctx, 'staff.deleted', { type: 'staff', id }, { displayName: row.displayName });
}

export async function reorderStaff(ctx: Ctx, ids: string[]): Promise<StaffDto[]> {
  await reorder(ctx.tx, staff, ids, 'staff member');
  await audit(ctx, 'staff.reordered', undefined, { ids });
  return listStaff(ctx.tx);
}

/** Whether the staff member provides the service (any active state). */
export async function assertProvides(tx: Tx, staffId: string, serviceId: string): Promise<void> {
  const [link] = await tx.select({ id: staffServices.staffId }).from(staffServices)
    .where(and(eq(staffServices.staffId, staffId), eq(staffServices.serviceId, serviceId)));
  if (!link) throw badRequest('This staff member does not provide the service');
}
