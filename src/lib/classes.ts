import type { PublicSession } from '@/server/sessions';

const WEEK = '日一二三四五六';
export const weekdayName = (date: string) => WEEK[new Date(`${date}T12:00:00Z`).getUTCDay()]!;
/** "12/18（五）19:30" */
export const sessionWhen = (s: Pick<PublicSession, 'date' | 'startTime' | 'endTime'>) =>
  `${Number(s.date.slice(5, 7))}/${Number(s.date.slice(8))}（${weekdayName(s.date)}）${s.startTime}${s.endTime ? `–${s.endTime}` : ''}`;
export const seatsText = (s: PublicSession) => (s.state === 'full' ? '已額滿' : s.state === 'closed' ? '已截止' : s.kind === 'open' ? '可選時段' : `剩 ${s.left} 位`);

/** Sessions that teach a course: its own, and open ones that offer it. */
export const sessionsOf = (sessions: PublicSession[], slug: string) =>
  sessions.filter((s) => s.kind !== 'market' && s.state !== 'closed' && (s.courseSlug === slug || s.choices.some((c) => c.works.some((w) => w.slug === slug))));

/** The weeks of a month as local dates, with nulls for days outside it. */
export function monthGrid(month: string): (string | null)[] {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const lead = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const cells: (string | null)[] = [...Array<null>(lead).fill(null), ...Array.from({ length: days }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)];
  while (cells.length % 7) cells.push(null);
  return cells;
}
export function addMonths(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
}
