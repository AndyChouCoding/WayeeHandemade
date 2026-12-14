import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { and, eq } from 'drizzle-orm';
// @ts-expect-error -- plain ESM data module without type declarations
import { articles, demoNotice, products, services as demoServices } from './instagram-content-manifest.mjs';
import type { Ctx } from '../src/server/audit.ts';
import { uploadImage } from '../src/server/assets.ts';
import { createService, createStaff, getStaff, updateService, updateStaff } from '../src/server/catalog.ts';
import { createContent, setContentStatus, updateContent, type ContentKind } from '../src/server/content.ts';
import { withTx } from '../src/server/db/client.ts';
import { contentEntries, services, staff } from '../src/server/db/schema.ts';
import { setWorkingHours } from '../src/server/schedules.ts';

/*
 * Imports the curated @wayee.studio Instagram posts (instagram-content-manifest.mjs) into this site's own
 * database and image storage: 6 articles and 4 products (published), 3 bookable demo courses with photos,
 * and one demo teacher with weekly hours. Everything is labelled as demo data. Re-running updates the
 * same entries (by slug or name) instead of duplicating them.
 */

type ContentItem = {
  sourceId: string; slug: string; title: string; category: string; excerpt: string; lead: string; images: string[];
  priceAmount?: number; material?: string; dimensions?: string; productionTime?: string;
};
type ServiceItem = { sourceId: string; name: string; description: string; durationMin: number; priceAmount: number; image: string };
type SourcePost = { id: string; source_url: string; caption: string; images: { filename: string }[] };

const TEACHER = '微雨老師';
const system = (tx: Ctx['tx']): Ctx => ({ tx, userId: null });

export interface ImportSummary { articles: number; products: number; services: number; selectedImages: number }

/** Checks the manifest against the exported posts; throws on any missing post or image. */
export async function planInstagramImport(sourceDir: string): Promise<{ summary: ImportSummary; posts: Map<string, SourcePost> }> {
  const source = JSON.parse(await readFile(path.join(sourceDir, 'posts.json'), 'utf8')) as { posts: SourcePost[] };
  const posts = new Map(source.posts.map((post) => [post.id, post]));
  const content = [...articles, ...products] as ContentItem[];
  for (const item of [...content, ...(demoServices as ServiceItem[])]) {
    if (!posts.has(item.sourceId)) throw new Error(`Missing source post ${item.sourceId}`);
  }
  for (const item of content) {
    const available = new Set(posts.get(item.sourceId)!.images.map((image) => image.filename));
    if (item.images.length > 8 || item.images.some((filename) => !available.has(filename))) throw new Error(`Invalid image selection for ${item.sourceId}`);
  }
  return {
    posts,
    summary: {
      articles: articles.length, products: products.length, services: demoServices.length,
      selectedImages: content.reduce((count, item) => count + item.images.length, 0) + demoServices.length,
    },
  };
}

export async function importInstagramContent(sourceDir: string, log: (line: string) => void = () => {}): Promise<ImportSummary> {
  const { summary, posts } = await planInstagramImport(sourceDir);
  const image = async (filename: string) => ({ bytes: new Uint8Array(await readFile(path.join(sourceDir, 'images', filename))), contentType: 'image/jpeg' });
  const bodyFor = (item: ContentItem) => {
    const original = posts.get(item.sourceId)!;
    return `${item.lead}\n\n> ${demoNotice}\n\n## 工作室原始分享\n\n${original.caption}\n\n[查看 Instagram 原始貼文](${original.source_url})`;
  };

  async function upsertContent(kind: ContentKind, item: ContentItem) {
    await withTx(async (tx) => {
      const ctx = system(tx);
      const [existing] = await tx.select().from(contentEntries).where(and(eq(contentEntries.kind, kind), eq(contentEntries.slug, item.slug)));
      let imageIds = existing?.imageIds ?? [];
      if (!existing || imageIds.length !== item.images.length) {
        imageIds = [];
        for (const filename of item.images) imageIds.push((await uploadImage(ctx, 'content-image', await image(filename))).id);
      }
      const input = {
        title: item.title, slug: item.slug, category: item.category, excerpt: item.excerpt, body: bodyFor(item), imageIds,
        priceAmount: item.priceAmount ?? 0, currency: 'TWD' as const,
        material: item.material ?? '', dimensions: item.dimensions ?? '', productionTime: item.productionTime ?? '',
      };
      const saved = existing ? await updateContent(ctx, kind, existing.id, input) : await createContent(ctx, kind, input);
      await setContentStatus(ctx, kind, saved.id, 'published');
      log(`${existing ? 'Updated' : 'Created'} ${kind}: ${item.slug}`);
    });
  }

  for (const item of articles as ContentItem[]) await upsertContent('posts', item);
  for (const item of products as ContentItem[]) await upsertContent('products', item);

  const serviceIds: string[] = [];
  for (const item of demoServices as ServiceItem[]) {
    await withTx(async (tx) => {
      const ctx = system(tx);
      const [existing] = await tx.select().from(services).where(eq(services.name, item.name));
      const input = { name: item.name, description: item.description, durationMin: item.durationMin, bufferBeforeMin: 0, bufferAfterMin: 0, priceAmount: item.priceAmount, active: true };
      const saved = existing ? await updateService(ctx, existing.id, input) : await createService(ctx, input);
      if (!existing) await uploadImage(ctx, 'service-image', await image(item.image), saved.id);
      serviceIds.push(saved.id);
      log(`${existing ? 'Updated' : 'Created'} service: ${item.name}`);
    });
  }

  await withTx(async (tx) => {
    const ctx = system(tx);
    const [existing] = await tx.select().from(staff).where(eq(staff.displayName, TEACHER));
    // Keep any other services the teacher was given in the admin.
    const current = existing ? (await getStaff(tx, existing.id)).serviceIds : [];
    const input = { displayName: TEACHER, title: '示範授課老師', active: true, serviceIds: [...new Set([...current, ...serviceIds])] };
    const teacher = existing ? await updateStaff(ctx, existing.id, input) : await createStaff(ctx, input);
    await setWorkingHours(ctx, teacher.id, { hours: Array.from({ length: 7 }, (_, weekday) => ({ weekday, start: '10:00', end: '17:00' })) });
    log(`${existing ? 'Updated' : 'Created'} staff: ${TEACHER}`);
  });
  return summary;
}
