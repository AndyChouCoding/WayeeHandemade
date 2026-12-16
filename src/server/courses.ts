import { and, asc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import type { AssetUrl } from './assets.ts';
import { audit, type Ctx } from './audit.ts';
import { assets, courses, type Course } from './db/schema.ts';
import type { Tx } from './db/client.ts';
import { badRequest, conflict, notFound } from './errors.ts';

export const CourseInput = z.strictObject({
  slug: z.string().max(100).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'must be lowercase words joined by hyphens'),
  name: z.string().trim().min(1).max(100),
  note: z.string().max(200).default(''),
  tags: z.array(z.string().trim().min(1).max(30)).max(10).default([]),
  description: z.string().max(5000).default(''),
  duration: z.string().max(100).default(''),
  technique: z.string().max(200).default(''),
  audience: z.string().max(200).default(''),
  groupSize: z.string().max(100).default(''),
  priceAmount: z.int().min(0).max(10_000_000).nullable().default(null),
  priceText: z.string().max(100).default(''),
  imageIds: z.array(z.uuid()).max(12).refine((ids) => new Set(ids).size === ids.length, 'must not repeat an image').default([]),
  wish: z.boolean().default(false),
  published: z.boolean().default(false),
});
export const CourseOrder = z.strictObject({ ids: z.array(z.uuid()).max(500) });
export type CourseDto = Course & { images: AssetUrl[] };

/** Uploaded content images by id; unknown ids are simply absent. */
export async function contentImages(tx: Tx, ids: string[]): Promise<Map<string, AssetUrl>> {
  const unique = [...new Set(ids)];
  if (!unique.length) return new Map();
  const rows = await tx.select({ id: assets.id, url: assets.url, contentType: assets.contentType }).from(assets)
    .where(and(eq(assets.kind, 'content-image'), inArray(assets.id, unique)));
  return new Map(rows.map((r) => [r.id, r]));
}

export async function assertImages(tx: Tx, ids: string[]): Promise<void> {
  const found = await contentImages(tx, ids);
  if (ids.some((id) => !found.has(id))) throw badRequest('Images must be uploaded content images');
}

export async function listCourses(tx: Tx, options: { published?: boolean } = {}): Promise<CourseDto[]> {
  const rows = await tx.select().from(courses).where(options.published ? eq(courses.published, true) : undefined)
    .orderBy(asc(courses.sortOrder), asc(courses.createdAt));
  const images = await contentImages(tx, rows.flatMap((r) => r.imageIds));
  return rows.map((r) => ({ ...r, images: r.imageIds.flatMap((id) => images.get(id) ?? []) }));
}

async function one(tx: Tx, id: string): Promise<CourseDto> {
  const [row] = await tx.select().from(courses).where(eq(courses.id, id));
  if (!row) throw notFound('Course not found');
  const images = await contentImages(tx, row.imageIds);
  return { ...row, images: row.imageIds.flatMap((i) => images.get(i) ?? []) };
}

async function assertSlug(tx: Tx, slug: string, exceptId?: string): Promise<void> {
  const [same] = await tx.select({ id: courses.id }).from(courses).where(eq(courses.slug, slug));
  if (same && same.id !== exceptId) throw conflict('SLUG_TAKEN', 'Another course uses this address');
}

export async function createCourse(ctx: Ctx, input: z.infer<typeof CourseInput>): Promise<CourseDto> {
  await assertImages(ctx.tx, input.imageIds);
  await assertSlug(ctx.tx, input.slug);
  const last = await ctx.tx.select({ n: courses.sortOrder }).from(courses);
  const [row] = await ctx.tx.insert(courses).values({ ...input, sortOrder: Math.max(-1, ...last.map((l) => l.n)) + 1 }).returning({ id: courses.id });
  await audit(ctx, 'course.created', { type: 'course', id: row!.id }, { name: input.name });
  return one(ctx.tx, row!.id);
}

export async function updateCourse(ctx: Ctx, id: string, input: z.infer<typeof CourseInput>): Promise<CourseDto> {
  await assertImages(ctx.tx, input.imageIds);
  await assertSlug(ctx.tx, input.slug, id);
  const [row] = await ctx.tx.update(courses).set(input).where(eq(courses.id, id)).returning({ id: courses.id });
  if (!row) throw notFound('Course not found');
  await audit(ctx, 'course.updated', { type: 'course', id }, { name: input.name, published: input.published });
  return one(ctx.tx, id);
}

/** Refused (409 IN_USE) while a class session refers to it: unpublish it instead. */
export async function deleteCourse(ctx: Ctx, id: string): Promise<void> {
  const [row] = await ctx.tx.delete(courses).where(eq(courses.id, id)).returning({ name: courses.name });
  if (!row) throw notFound('Course not found');
  await audit(ctx, 'course.deleted', { type: 'course', id }, { name: row.name });
}

export async function reorderCourses(ctx: Ctx, ids: string[]): Promise<CourseDto[]> {
  const known = (await ctx.tx.select({ id: courses.id }).from(courses)).map((r) => r.id);
  if (ids.length !== known.length || new Set(ids).size !== ids.length || ids.some((id) => !known.includes(id))) throw badRequest('Send every course id once');
  for (const [sortOrder, id] of ids.entries()) await ctx.tx.update(courses).set({ sortOrder }).where(eq(courses.id, id));
  return listCourses(ctx.tx);
}
