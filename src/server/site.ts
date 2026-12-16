import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { audit, type Ctx } from './audit.ts';
import { assertImages, contentImages } from './courses.ts';
import { siteContent } from './db/schema.ts';
import type { Tx } from './db/client.ts';
import { conflict } from './errors.ts';

/** Home page, teachers and photo wall: one document edited in the admin. */

const image = z.uuid().nullable().default(null);
const httpsUrl = z.string().max(500).refine((v) => {
  if (v === '') return true;
  try { const u = new URL(v); return u.protocol === 'https:' && !u.username && !u.password; } catch { return false; }
}, 'must be an https:// address or empty').default('');
/** A path on this site, a section (#calendar) or an https:// address. */
const link = z.string().max(500).refine((v) => v === '' || /^(\/(?![/\\])|#)/.test(v) || httpsUrl.safeParse(v).success, 'must be a path on this site or an https:// address').default('');
const tag = z.string().trim().min(1).max(30);

export const SiteContent = z.strictObject({
  seasonal: z.enum(['none', 'christmas']).default('none'),
  hero: z.array(z.strictObject({
    imageId: image, tab: z.string().max(20).default(''), title: z.string().max(60), subtitle: z.string().max(200).default(''), cta: z.string().max(20).default(''), link,
  })).max(8).default([]),
  crafts: z.array(z.strictObject({ name: z.string().trim().min(1).max(30), imageId: image })).max(16).default([]),
  about: z.strictObject({ title: z.string().max(60).default(''), text: z.string().max(5000).default(''), imageId: image }).default({ title: '', text: '', imageId: null }),
  cooperation: z.strictObject({ items: z.array(z.string().trim().min(1).max(40)).max(20).default([]), imageId: image }).default({ items: [], imageId: null }),
  links: z.strictObject({ shop: httpsUrl, map: httpsUrl, line: httpsUrl, facebook: httpsUrl, instagram: httpsUrl }).default({ shop: '', map: '', line: '', facebook: '', instagram: '' }),
  team: z.array(z.strictObject({
    name: z.string().trim().min(1).max(40), skill: z.string().max(60).default(''), bio: z.string().max(3000).default(''), imageId: image,
    instagram: httpsUrl, instagramName: z.string().max(60).default(''),
  })).max(20).default([]),
  tagGroups: z.array(z.strictObject({ name: z.string().trim().min(1).max(20), tags: z.array(tag).max(40) })).max(6).default([]),
  gallery: z.array(z.strictObject({ imageId: z.uuid(), tags: z.array(tag).max(12).default([]) })).max(400).default([]),
});
export type SiteContentValue = z.infer<typeof SiteContent>;
export const UpdateSite = z.strictObject({ value: SiteContent, updatedAt: z.string().nullable() });
export type SiteDto = { value: SiteContentValue; images: Record<string, string>; updatedAt: string | null };

const imageIds = (v: SiteContentValue): string[] => [
  ...v.hero.map((h) => h.imageId), ...v.crafts.map((c) => c.imageId), v.about.imageId, v.cooperation.imageId,
  ...v.team.map((t) => t.imageId), ...v.gallery.map((g) => g.imageId),
].filter((id): id is string => !!id);

/** The stored document with image URLs; every field has a default, so an empty site still renders. */
export async function getSite(tx: Tx): Promise<SiteDto> {
  const [row] = await tx.select().from(siteContent).where(eq(siteContent.id, 1));
  const value = SiteContent.parse(row?.value ?? {});
  const images = await contentImages(tx, imageIds(value));
  return { value, images: Object.fromEntries([...images].map(([id, a]) => [id, a.url])), updatedAt: row?.updatedAt.toISOString() ?? null };
}

/** Replaces the document. `updatedAt` must be the version that was edited, or 409 SITE_CHANGED. */
export async function updateSite(ctx: Ctx, input: z.infer<typeof UpdateSite>): Promise<SiteDto> {
  const [row] = await ctx.tx.select().from(siteContent).where(eq(siteContent.id, 1)).for('update');
  if ((row?.updatedAt.toISOString() ?? null) !== input.updatedAt) throw conflict('SITE_CHANGED', 'Someone else saved the site content meanwhile; reload and try again');
  await assertImages(ctx.tx, imageIds(input.value));
  const updatedAt = new Date();
  await ctx.tx.insert(siteContent).values({ id: 1, value: input.value, updatedAt }).onConflictDoUpdate({ target: siteContent.id, set: { value: input.value, updatedAt } });
  await audit(ctx, 'site.updated', { type: 'site', id: '1' });
  return getSite(ctx.tx);
}
