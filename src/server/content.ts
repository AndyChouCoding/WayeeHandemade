import { and, desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { audit, type Ctx } from './audit.ts';
import type { AssetUrl } from './assets.ts';
import { assets, contentEntries, type ContentRow } from './db/schema.ts';
import type { Tx } from './db/client.ts';
import { badRequest, notFound } from './errors.ts';

export type ContentKind = 'posts' | 'products';
export const ContentKindParam = z.enum(['posts', 'products']);
export const ContentInput = z.strictObject({
  title: z.string().min(1).max(160).regex(/\S/),
  slug: z.string().max(100).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'must be lowercase words joined by hyphens'),
  category: z.string().max(80).default(''),
  excerpt: z.string().max(500).default(''),
  body: z.string().max(50_000).default(''),
  imageIds: z.array(z.uuid()).max(8).refine((ids) => new Set(ids).size === ids.length, 'must not repeat an image').default([]),
  priceAmount: z.int().min(0).max(2_147_483_647).default(0),
  currency: z.enum(['TWD', 'USD', 'JPY']).default('TWD'),
  material: z.string().max(200).default(''),
  dimensions: z.string().max(200).default(''),
  productionTime: z.string().max(200).default(''),
});
export const ContentStatus = z.strictObject({ status: z.enum(['draft', 'published', 'archived']) });

export type ContentDto = Omit<ContentRow, 'createdAt'> & { images: AssetUrl[] };

async function images(tx: Tx, ids: string[]): Promise<AssetUrl[]> {
  if (!ids.length) return [];
  const rows = await tx.select().from(assets).where(and(eq(assets.kind, 'content-image'), inArray(assets.id, ids)));
  if (rows.length !== ids.length) throw badRequest('Images must be uploaded content images');
  return ids.map((id) => {
    const asset = rows.find((a) => a.id === id)!;
    return { id, url: asset.url, contentType: asset.contentType };
  });
}

async function dto(tx: Tx, row: ContentRow): Promise<ContentDto> {
  const visible: Partial<ContentRow> = { ...row };
  delete visible.createdAt;
  return { ...(visible as Omit<ContentRow, 'createdAt'>), images: await images(tx, row.imageIds) };
}

export async function listContent(tx: Tx, kind: ContentKind, published = false): Promise<ContentDto[]> {
  const rows = await tx.select().from(contentEntries)
    .where(and(eq(contentEntries.kind, kind), published ? eq(contentEntries.status, 'published') : undefined))
    .orderBy(desc(contentEntries.publishedAt), desc(contentEntries.createdAt), desc(contentEntries.id));
  return Promise.all(rows.map((row) => dto(tx, row)));
}

/** Admin: by id. Public (`published`): by slug, published only. */
export async function getContent(tx: Tx, kind: ContentKind, idOrSlug: string, published = false): Promise<ContentDto> {
  const [row] = await tx.select().from(contentEntries).where(and(
    eq(contentEntries.kind, kind),
    published ? eq(contentEntries.slug, idOrSlug) : eq(contentEntries.id, idOrSlug),
    published ? eq(contentEntries.status, 'published') : undefined,
  ));
  if (!row) throw notFound('Content not found');
  return dto(tx, row);
}

export async function createContent(ctx: Ctx, kind: ContentKind, input: z.infer<typeof ContentInput>): Promise<ContentDto> {
  await images(ctx.tx, input.imageIds);
  const [row] = await ctx.tx.insert(contentEntries).values({ ...input, kind }).returning();
  await audit(ctx, 'content.created', { type: 'content', id: row!.id }, { kind });
  return dto(ctx.tx, row!);
}

export async function updateContent(ctx: Ctx, kind: ContentKind, id: string, input: z.infer<typeof ContentInput>): Promise<ContentDto> {
  await images(ctx.tx, input.imageIds);
  // Any edit withdraws the old version until an admin explicitly publishes it again.
  const [row] = await ctx.tx.update(contentEntries).set({ ...input, status: 'draft' })
    .where(and(eq(contentEntries.kind, kind), eq(contentEntries.id, id))).returning();
  if (!row) throw notFound('Content not found');
  await audit(ctx, 'content.updated', { type: 'content', id }, { kind, status: 'draft' });
  return dto(ctx.tx, row);
}

export async function setContentStatus(ctx: Ctx, kind: ContentKind, id: string, status: z.infer<typeof ContentStatus>['status']): Promise<ContentDto> {
  const [row] = await ctx.tx.update(contentEntries).set({ status, publishedAt: status === 'published' ? new Date() : undefined })
    .where(and(eq(contentEntries.kind, kind), eq(contentEntries.id, id))).returning();
  if (!row) throw notFound('Content not found');
  await audit(ctx, 'content.status_changed', { type: 'content', id }, { kind, status });
  return dto(ctx.tx, row);
}
