import { createHash } from 'node:crypto';
import { and, eq, gte, inArray, like, sql } from 'drizzle-orm';
import { z } from 'zod';
import { uploadImage, MAX_IMAGE_BYTES } from '../src/server/assets.ts';
import type { Ctx } from '../src/server/audit.ts';
import { ACTIVE_STATUSES } from '../src/server/bookings.ts';
import { CourseInput, createCourse, updateCourse } from '../src/server/courses.ts';
import { withTx } from '../src/server/db/client.ts';
import { assets, bookings, classSessions, contentEntries, courses, services } from '../src/server/db/schema.ts';
import { SessionInput, updateSession, createSession } from '../src/server/sessions.ts';
import { getSite, SiteContent, updateSite } from '../src/server/site.ts';
import { addDays, formatLocalDateTime, formatMinutesOfDay, parseMinutesOfDay, toZoned } from '../src/shared/time.ts';
// @ts-expect-error -- plain ESM data module without type declarations
import { articles, products, services as demoServices } from './instagram-content-manifest.mjs';
import { about, cooperation, courseSlugs, crafts, links, tagNames, team } from './official-site-manifest.ts';

/*
 * Moves the previous website's public content into this site: courses, requested classes, photos,
 * teachers, home page and the sessions from today on. Placeholder courses (marked 示範) and stock photos
 * are left out. Re-running updates the same entries, so it can be run once more right before switching.
 *
 * Seats already booked there are public only as counts; they are kept as `reserved` seats. Once a
 * session has bookings on this site, its seats are the studio's to manage and are not touched again.
 */

export const SOURCE = 'https://wayeestudio.vercel.app/';
export const CONTENT_API = 'https://script.google.com/macros/s/AKfycbybn6iiEQ-_SChUaRb2VbuxbTi8lEJizn2o1_OLFVreV0yRXVRMYODwi83yOotPdtoz/exec?action=content';
const TIMEZONE = 'Asia/Taipei';
const DEFAULT_MINUTES = 120;

const text = z.union([z.string(), z.number()]).nullish().transform((v) => String(v ?? '').trim());
const Tags = z.array(z.string()).nullish().transform((v) => v ?? []);
const Source = z.object({
  hero: z.array(z.object({ image: text, tab: text, title: text, subtitle: text, cta: text, link: text })),
  courses: z.record(z.string(), z.object({ name: text, fee: text, published: z.boolean().optional(), page: z.object({ images: Tags, tags: Tags, description: text, gallery: Tags }).optional() })),
  schedule: z.array(z.object({
    id: z.string(), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), time: text, end: text, title: text, fee: text, course: z.string().optional(),
    hot: z.boolean().optional(), market: z.boolean().optional(), open: z.boolean().optional(), cap: text, cats: Tags,
    items: z.array(z.object({ type: z.string().optional(), id: z.string().optional(), cat: z.string().optional() })).nullish().transform((v) => v ?? []),
  })),
  crafts: z.array(z.object({ id: z.string(), name: text, note: text, tags: Tags, images: Tags, description: text, duration: text, technique: text, audience: text, seats: text, fee: text, wish: z.boolean().optional(), pending: z.boolean().optional() })),
  photos: z.array(z.object({ image: z.string(), tags: Tags })),
  tagGroups: z.array(z.object({ name: text, tags: Tags })),
  settings: z.object({ capacity: z.coerce.number().int().min(1).max(200).optional() }).nullish(),
  booked: z.record(z.string(), z.array(z.tuple([text, z.coerce.number().int().min(0)]))).nullish().transform((v) => v ?? {}),
});
type SourceData = z.infer<typeof Source>;

const own = (path: string) => /^public\/images\/[^?#]+\.(?:webp|jpe?g|png)$/i.test(path) && !path.split('/').includes('..');
const tagOf = (tag: string) => tagNames[tag] ?? tag;
const tagsOf = (tags: string[]) => [...new Set(tags.map(tagOf))].slice(0, 10);
const slugOf = (id: string) => courseSlugs[id] ?? `course-${id.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;
const isPlaceholder = (value: unknown) => JSON.stringify(value).includes('示範文案');

/** "NT $690", "490", "NT$ 980／人" → a price; anything else stays as written. */
export function parseFee(fee: string): { priceAmount: number | null; priceText: string } {
  const plain = /^(?:NT\s*\$?\s*)?([\d,]+)\s*(?:元)?(?:\s*[／/]\s*人)?$/i.exec(fee);
  return plain ? { priceAmount: Number(plain[1]!.replace(/,/g, '')), priceText: '' } : { priceAmount: null, priceText: fee.slice(0, 100) };
}

/** Class length from its description ("90–120分鐘", "約 4－5 小時"), the longer end; two hours if unsaid. */
export function parseMinutes(description: string): number {
  const found = /(?:(\d+(?:\.\d+)?)\s*[~～–—－-]\s*)?(\d+(?:\.\d+)?)\s*(分鐘|小時)/.exec(description);
  if (!found) return DEFAULT_MINUTES;
  const minutes = Math.round(Number(found[2]) * (found[3] === '小時' ? 60 : 1));
  return minutes >= 30 && minutes <= 600 ? minutes : DEFAULT_MINUTES;
}

export interface Plan {
  data: SourceData;
  today: string;
  courses: { id: string; input: Omit<z.input<typeof CourseInput>, 'imageIds'>; images: string[]; minutes: number }[];
  sessions: { key: string; input: z.input<typeof SessionInput>; courseSlug: string | null; choices: { category: string; slugs: string[] }[] }[];
  gallery: { image: string; tags: string[] }[];
  hero: { image: string; tab: string; title: string; subtitle: string; cta: string; link: string }[];
  skipped: string[];
}

/** Reads the source and works out what would be written; no database access. */
export function planOfficialImport(raw: unknown, now = new Date()): Plan {
  const data = Source.parse(raw);
  const today = toZoned(now, TIMEZONE).date;
  const skipped: string[] = [];
  const plan: Plan = { data, today, courses: [], sessions: [], gallery: [], hero: [], skipped };

  for (const [id, c] of Object.entries(data.courses)) {
    if (!c.page || isPlaceholder(c)) { skipped.push(`課程「${c.name}」：示範內容`); continue; }
    plan.courses.push({
      id, minutes: parseMinutes(c.page.description), images: [...new Set([...c.page.images, ...c.page.gallery])].filter(own).slice(0, 12),
      input: { slug: slugOf(id), name: c.name, tags: tagsOf(c.page.tags), description: c.page.description, ...parseFee(c.fee), published: c.published !== false },
    });
  }
  for (const c of data.crafts) {
    if (c.pending || isPlaceholder(c)) { skipped.push(`許願課程「${c.name}」：示範內容`); continue; }
    plan.courses.push({
      id: c.id, minutes: parseMinutes(c.duration), images: [...new Set(c.images)].filter(own).slice(0, 12),
      input: {
        slug: slugOf(c.id), name: c.name, note: c.note, tags: tagsOf(c.tags), description: c.description, duration: c.duration, technique: c.technique, audience: c.audience, groupSize: c.seats,
        ...parseFee(c.fee), wish: c.wish !== false, published: true,
      },
    });
  }

  const known = new Map(plan.courses.map((c) => [c.id, c]));
  const fixedAt = new Set<string>();
  for (const s of [...data.schedule].sort((a, b) => Number(!!a.open) - Number(!!b.open))) {
    if (s.date < today) continue;
    const label = `${s.date} ${s.time} ${s.title || known.get(s.course ?? '')?.input.name || ''}`.trim();
    const course = s.course ? known.get(s.course) : undefined;
    if (s.course && !course) { skipped.push(`場次 ${label}：課程未匯入`); continue; }
    const startMinute = parseMinutesOfDay(s.time) ?? (s.market ? 600 : null);
    if (startMinute === null) { skipped.push(`場次 ${label}：沒有時間`); continue; }
    const length = s.market ? 420 : course?.minutes ?? DEFAULT_MINUTES;
    const endMinute = s.open ? parseMinutesOfDay(s.end) : startMinute + length;
    if (endMinute === null || endMinute <= startMinute) { skipped.push(`場次 ${label}：沒有結束時間`); continue; }
    const at = (minute: number) => `${addDays(s.date, Math.floor(minute / 1440))}T${formatMinutesOfDay(minute % 1440)}`;

    const choices = new Map<string, string[]>(s.cats.map((c) => [tagOf(c), []]));
    for (const item of s.items) {
      const work = item.id ? known.get(item.id) : undefined;
      if (!work) { skipped.push(`場次 ${label}：作品 ${item.id ?? ''} 未匯入`); continue; }
      const category = tagOf(item.cat || work.input.tags?.[0] || '其他');
      const list = choices.get(category) ?? [];
      if (!list.includes(work.input.slug)) list.push(work.input.slug);
      choices.set(category, list);
    }
    if (s.open && !choices.size) { skipped.push(`場次 ${label}：沒有可選的項目`); continue; }

    // Counts are per start time there; give them to one session, as the classroom's seats are shared.
    let reserved = 0;
    for (const [time, people] of data.booked[s.date] ?? []) {
      const minute = parseMinutesOfDay(time);
      const slot = `${s.date} ${time}`;
      if (minute === null || fixedAt.has(slot) || s.market) continue;
      if (s.open ? minute >= startMinute && minute < endMinute : minute === startMinute) { reserved += people; fixedAt.add(slot); }
    }
    plan.sessions.push({
      key: `official:${s.id}`, courseSlug: course?.input.slug ?? null, choices: [...choices].map(([category, slugs]) => ({ category, slugs })),
      input: {
        kind: s.market ? 'market' : s.open ? 'open' : 'fixed', title: course ? '' : s.title || '手作課', start: at(startMinute), end: at(endMinute),
        capacity: Number(s.cap) > 0 ? Number(s.cap) : null, reserved, featured: !!s.hot, ...(course || s.open ? {} : parseFee(s.fee)),
      },
    });
  }
  for (const [date, list] of Object.entries(data.booked)) {
    if (date >= today) for (const [time, people] of list) if (people && !fixedAt.has(`${date} ${time}`)) skipped.push(`${date} ${time} 已有 ${people} 人預約，但找不到對應場次，請人工處理`);
  }

  for (const p of data.photos) {
    if (own(p.image)) plan.gallery.push({ image: p.image, tags: [...new Set(p.tags.map(tagOf))].slice(0, 12) });
    else skipped.push(`照片 ${p.image.slice(0, 60)}：圖庫照`);
  }
  for (const h of data.hero) {
    const target = /^(?:course|craft)\.html\?id=([\w-]+)/.exec(h.link);
    const link = target ? (known.has(target[1]!) ? `/courses/${slugOf(target[1]!)}` : '/courses') : h.link.startsWith('#') ? `/${h.link}` : /^https:/.test(h.link) ? h.link : '/';
    if (own(h.image)) plan.hero.push({ ...h, title: h.title.replace(/\s*\n\s*/g, '\n'), link });
    else skipped.push(`主視覺「${h.tab}」：圖庫照`);
  }
  return plan;
}

/** The same source file always becomes the same image id, so a second run uploads nothing again. */
export function imageId(path: string): string {
  const h = createHash('sha256').update(`official-site:${path}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

export type LoadImage = (path: string) => Promise<Uint8Array>;
export const loadFromSite: LoadImage = async (path) => {
  const response = await fetch(new URL(path.split('/').map(encodeURIComponent).join('/'), SOURCE), { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
};

const typeOf = (b: Uint8Array) => (b[0] === 0xff && b[1] === 0xd8 ? 'image/jpeg' : b[0] === 137 && b[1] === 80 ? 'image/png' : 'image/webp');

export async function importOfficialSite(plan: Plan, loadImage: LoadImage = loadFromSite, log: (line: string) => void = () => {}): Promise<{ courses: number; sessions: number; images: number; photos: number; missing: string[] }> {
  const sys = (tx: Ctx['tx']): Ctx => ({ tx, userId: null });
  const missing: string[] = [];

  // Images first, one transaction each: an interrupted run keeps what it already stored.
  const stored = new Set<string>();
  const paths = [...new Set([
    ...plan.hero.map((h) => h.image), ...plan.courses.flatMap((c) => c.images), ...plan.gallery.map((g) => g.image),
    ...crafts.map((c) => c.image), about.image, cooperation.image, ...team.map((t) => t.image),
  ])];
  for (const path of paths) {
    const id = imageId(path);
    const [existing] = await withTx((tx) => tx.select({ id: assets.id }).from(assets).where(eq(assets.id, id)));
    if (!existing) {
      try {
        const bytes = await loadImage(path);
        if (bytes.length > MAX_IMAGE_BYTES) throw new Error(`${path}: larger than 4 MiB`);
        await withTx((tx) => uploadImage(sys(tx), 'content-image', { bytes, contentType: typeOf(bytes) }, null, id));
        log(`image ${path}`);
      } catch (error) {
        missing.push(error instanceof Error ? error.message : String(error));
        continue;
      }
    }
    stored.add(path);
  }
  const image = (path: string) => (stored.has(path) ? imageId(path) : null);

  await withTx(async (tx) => {
    const ctx = sys(tx);
    if (plan.data.settings?.capacity) await tx.execute(sql`UPDATE studio SET class_capacity = ${plan.data.settings.capacity} WHERE id = 1`);
    const ids = new Map<string, string>();
    for (const c of plan.courses) {
      const input = CourseInput.parse({ ...c.input, imageIds: c.images.filter((p) => stored.has(p)).map(imageId) });
      const [existing] = await tx.select({ id: courses.id }).from(courses).where(eq(courses.slug, input.slug));
      ids.set(input.slug, (existing ? await updateCourse(ctx, existing.id, input) : await createCourse(ctx, input)).id);
      log(`${existing ? 'updated' : 'created'} course ${input.slug}`);
    }
    for (const s of plan.sessions) {
      const input = SessionInput.parse({ ...s.input, courseId: s.courseSlug ? ids.get(s.courseSlug) : null, choices: s.choices.map((c) => ({ category: c.category, courseIds: c.slugs.map((slug) => ids.get(slug)!) })) });
      const [existing] = await tx.select().from(classSessions).where(eq(classSessions.importKey, s.key));
      if (!existing) {
        const created = await createSession(ctx, input);
        await tx.update(classSessions).set({ importKey: s.key }).where(eq(classSessions.id, created.id));
      } else if (existing.status === 'scheduled') {
        const [booked] = await tx.select({ id: bookings.id }).from(bookings).where(and(eq(bookings.sessionId, existing.id), inArray(bookings.status, [...ACTIVE_STATUSES]))).limit(1);
        if (booked) log(`kept ${s.key} (${input.start}): it has bookings on this site`);
        else await updateSession(ctx, existing.id, { ...input, note: existing.note });
      }
    }
    const keys = new Set(plan.sessions.map((s) => s.key));
    const here = await tx.select().from(classSessions).where(and(like(classSessions.importKey, 'official:%'), eq(classSessions.status, 'scheduled'), gte(sql`lower(${classSessions.period})`, sql`now()`)));
    for (const row of here) if (!keys.has(row.importKey!)) log(`no longer on the previous website: ${formatLocalDateTime(row.period.start, TIMEZONE)} ${row.title}; cancel it in the admin if it is off`);

    const site = await getSite(tx);
    const value = SiteContent.parse({
      seasonal: site.updatedAt ? site.value.seasonal : 'christmas',
      hero: plan.hero.map((h) => ({ imageId: image(h.image), tab: h.tab, title: h.title, subtitle: h.subtitle, cta: h.cta, link: h.link })),
      crafts: crafts.map((c) => ({ name: c.name, imageId: image(c.image) })),
      about: { title: about.title, text: about.text, imageId: image(about.image) },
      cooperation: { items: cooperation.items, imageId: image(cooperation.image) },
      links,
      team: team.map(({ image: photo, ...t }) => ({ ...t, imageId: image(photo) })),
      tagGroups: plan.data.tagGroups.map((g) => ({ name: g.name === '專注' ? '心情' : g.name, tags: [...new Set(g.tags.map(tagOf))] })),
      gallery: plan.gallery.filter((g) => stored.has(g.image)).map((g) => ({ imageId: imageId(g.image), tags: g.tags })),
    });
    await updateSite(ctx, { value, updatedAt: site.updatedAt });
  });
  return { courses: plan.courses.length, sessions: plan.sessions.length, images: stored.size, photos: plan.gallery.filter((g) => stored.has(g.image)).length, missing };
}

/** Hides the Instagram demo entries this content replaces. Nothing is deleted. */
export async function retireDemo(): Promise<{ entries: number; services: number }> {
  return withTx(async (tx) => {
    const slugs = [...articles, ...products].map((a: { slug: string }) => a.slug);
    const entries = await tx.update(contentEntries).set({ status: 'archived' }).where(inArray(contentEntries.slug, slugs)).returning({ id: contentEntries.id });
    const hidden = await tx.update(services).set({ active: false }).where(inArray(services.name, demoServices.map((s: { name: string }) => s.name))).returning({ id: services.id });
    return { entries: entries.length, services: hidden.length };
  });
}
