export type ContentKind = 'posts' | 'products';
export interface ContentEntry {
  id: string; kind: ContentKind; slug: string; title: string; category: string;
  excerpt: string; body: string; status: 'published';
  images: { id: string; url: string; contentType: string }[];
  priceAmount: number; currency: string; material: string; dimensions: string;
  productionTime: string; publishedAt: string | null;
}
export type ContentResult<T> = { data: T; error: null } | { data: null; error: 'unavailable' | 'not-found' };
export function postView(entry: ContentEntry) {
  return { slug: entry.slug, date: entry.publishedAt ? new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei' }).format(new Date(entry.publishedAt)) : '', title: entry.title, tag: entry.category, excerpt: entry.excerpt, images: entry.images };
}
export function productView(entry: ContentEntry) {
  return { id: entry.slug, name: entry.title, category: entry.category, price: new Intl.NumberFormat('zh-TW', { style: 'currency', currency: entry.currency, maximumFractionDigits: entry.currency === 'USD' ? 2 : 0, minimumFractionDigits: entry.currency === 'USD' ? 2 : 0 }).format(entry.priceAmount / (entry.currency === 'USD' ? 100 : 1)), note: [entry.dimensions, entry.material].filter(Boolean).join('・'), images: entry.images };
}
