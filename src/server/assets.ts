import { randomUUID } from 'node:crypto';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { audit, type Ctx } from './audit.ts';
import { assets, services } from './db/schema.ts';
import type { Tx } from './db/client.ts';
import { badRequest, notFound } from './errors.ts';
import { putObject } from './storage.ts';

export type AssetKind = 'logo' | 'service-image' | 'content-image';
export type AssetUrl = { id: string; url: string; contentType: string };
/** Below Vercel's 4.5 MB request body limit for functions. */
export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;

/** The file's first bytes must match its declared type. */
export function validSignature(contentType: string, bytes: Uint8Array): boolean {
  if (contentType === 'image/png') return bytes.length >= 8 && [137, 80, 78, 71, 13, 10, 26, 10].every((value, index) => bytes[index] === value);
  if (contentType === 'image/jpeg') return bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  return contentType === 'image/webp' && bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP';
}

async function assertService(tx: Tx, id: string): Promise<void> {
  const [service] = await tx.select({ id: services.id }).from(services).where(eq(services.id, id));
  if (!service) throw notFound('Service not found');
}

/** Stores a verified image and records it (`id` is given only by importers, to recognise it again). */
export async function uploadImage(ctx: Ctx, kind: AssetKind, file: { bytes: Uint8Array; contentType: string }, serviceId: string | null = null, id: string = randomUUID()): Promise<AssetUrl> {
  if (!(IMAGE_TYPES as readonly string[]).includes(file.contentType)) throw badRequest('Only PNG, JPEG and WebP images are supported');
  if (file.bytes.length < 1 || file.bytes.length > MAX_IMAGE_BYTES) throw badRequest('Images must be between 1 byte and 4 MiB');
  if (!validSignature(file.contentType, file.bytes)) throw badRequest('The file is not a supported image');
  if (kind === 'service-image') await assertService(ctx.tx, serviceId!);
  const stored = await putObject(id, file.bytes, file.contentType);
  await ctx.tx.insert(assets).values({ id, kind, serviceId, objectKey: stored.key, url: stored.url, contentType: file.contentType, size: file.bytes.length });
  await audit(ctx, `${kind}.uploaded`, { type: 'asset', id }, serviceId ? { serviceId } : {});
  return { id, url: stored.url, contentType: file.contentType };
}

/** The most recent image of a kind (the logo, or a service's image). */
export async function latestImage(tx: Tx, kind: AssetKind, serviceId: string | null = null): Promise<AssetUrl | null> {
  if (kind === 'service-image') await assertService(tx, serviceId!);
  const [asset] = await tx.select().from(assets)
    .where(and(eq(assets.kind, kind), serviceId ? eq(assets.serviceId, serviceId) : isNull(assets.serviceId)))
    .orderBy(desc(assets.createdAt)).limit(1);
  return asset ? { id: asset.id, url: asset.url, contentType: asset.contentType } : null;
}
