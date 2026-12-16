import { cache } from 'react';
import { eq } from 'drizzle-orm';
import { site } from '@/data/site';
import { listCourses, type CourseDto } from '@/server/courses';
import { withTx } from '@/server/db/client';
import { contentEntries } from '@/server/db/schema';
import { publicSessions, type PublicSession } from '@/server/sessions';
import { getSite, SiteContent, type SiteContentValue } from '@/server/site';
import { getSettings } from '@/server/studio';
import { classPriceLabel } from '@/shared/classes';
import { addDays, toZoned } from '@/shared/time';

/** Storefront data read once per request. A database problem is logged and shown as missing content. */

export type SiteView = SiteContentValue & { image: (id: string | null) => string | undefined; nav: NavItem[]; line: string; hasProducts: boolean };
export type NavItem = { label: string; href: string; external?: boolean };
export type CourseCardData = { slug: string; name: string; note: string; tags: string[]; image?: string; priceLabel: string };

export const getSiteView = cache(async (): Promise<SiteView> => {
  let value = SiteContent.parse({});
  let images: Record<string, string> = {};
  let kinds: string[] = [];
  try {
    [{ value, images }, kinds] = await withTx(async (tx) => [
      await getSite(tx),
      (await tx.selectDistinct({ kind: contentEntries.kind }).from(contentEntries).where(eq(contentEntries.status, 'published'))).map((r) => r.kind),
    ] as const);
  } catch (error) {
    console.error('Site content unavailable', error instanceof Error ? error.message : error);
  }
  const hasProducts = kinds.includes('products');
  return {
    ...value, hasProducts,
    image: (id) => (id ? images[id] : undefined),
    line: value.links.line || site.line,
    nav: [
      { label: '課程', href: '/courses' },
      { label: '預約', href: '/booking' },
      { label: '照片牆', href: '/works' },
      ...(value.team.length ? [{ label: '認識我們', href: '/team' }] : []),
      ...(hasProducts ? [{ label: '器物', href: '/shop' }] : []),
      ...(kinds.includes('posts') ? [{ label: '日誌', href: '/journal' }] : []),
      ...(value.links.shop ? [{ label: '線上商城', href: value.links.shop, external: true }] : []),
    ],
  };
});

export const toCard = (c: CourseDto): CourseCardData => ({ slug: c.slug, name: c.name, note: c.note, tags: c.tags, image: c.images[0]?.url, priceLabel: classPriceLabel(c) });

export const getCourses = cache(async (): Promise<CourseDto[] | null> => {
  try {
    return await withTx((tx) => listCourses(tx, { published: true }));
  } catch (error) {
    console.error('Courses unavailable', error instanceof Error ? error.message : error);
    return null;
  }
});

export type Schedule = { today: string; minLeadMinutes: number; cancelCutoffMinutes: number; sessions: PublicSession[] };

/** This month's sessions (past ones too, for the calendar) and everything scheduled in the next year. */
export const getSchedule = cache(async (): Promise<Schedule | null> => {
  try {
    return await withTx(async (tx) => {
      const { timezone, minLeadMinutes, cancelCutoffMinutes } = await getSettings(tx);
      const today = toZoned(new Date(), timezone).date;
      const from = `${today.slice(0, 8)}01`;
      return { today, minLeadMinutes, cancelCutoffMinutes, sessions: await publicSessions(tx, { from, to: addDays(from, 365) }) };
    });
  } catch (error) {
    console.error('Class schedule unavailable', error instanceof Error ? error.message : error);
    return null;
  }
});
