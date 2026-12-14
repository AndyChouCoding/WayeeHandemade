import { getContent, listContent, type ContentDto } from '@/server/content';
import { withTx } from '@/server/db/client';
import { HttpError } from '@/server/errors';
import type { ContentEntry, ContentKind, ContentResult } from './content';

/** Published content straight from the database (the storefront's own backend). */
function toEntry(row: ContentDto): ContentEntry {
  return {
    id: row.id, kind: row.kind as ContentKind, slug: row.slug, title: row.title, category: row.category,
    excerpt: row.excerpt, body: row.body, status: 'published', images: row.images,
    priceAmount: row.priceAmount, currency: row.currency, material: row.material, dimensions: row.dimensions,
    productionTime: row.productionTime, publishedAt: row.publishedAt?.toISOString() ?? null,
  };
}

async function load<T>(read: () => Promise<T>): Promise<ContentResult<T>> {
  try {
    return { data: await read(), error: null };
  } catch (error) {
    if (error instanceof HttpError && error.status === 404) return { data: null, error: 'not-found' };
    console.error('Content unavailable', error instanceof Error ? error.message : error);
    return { data: null, error: 'unavailable' };
  }
}

export const contentList = (kind: ContentKind) => load(() => withTx((tx) => listContent(tx, kind, true)).then((rows) => rows.map(toEntry)));

export const contentDetail = (kind: ContentKind, slug: string) => {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length > 100) return Promise.resolve<ContentResult<ContentEntry>>({ data: null, error: 'not-found' });
  return load(() => withTx((tx) => getContent(tx, kind, slug, true)).then(toEntry));
};
