import Box from '@mui/material/Box';
import type { Metadata } from 'next';
import CourseCard, { cardGrid } from '@/components/classes/CourseCard';
import SectionTitle from '@/components/classes/SectionTitle';
import ContentMessage from '@/components/ContentMessage';
import PageHeader from '@/components/PageHeader';
import Wrap, { secPadding } from '@/components/Wrap';
import { sessionsOf, sessionWhen } from '@/lib/classes';
import { getCourses, getSchedule, toCard } from '@/lib/site-server';

export const metadata: Metadata = { title: '課程', description: '微雨漫作的手作課程：鉤針編織、肌理畫、黏土、羊毛氈、曼陀羅點點畫、石膏彩繪與扭扭棒。' };

export default async function CoursesPage() {
  const [courses, schedule] = await Promise.all([getCourses(), getSchedule()]);
  const all = (courses ?? []).map((course) => ({ course, next: sessionsOf(schedule?.sessions ?? [], course.slug)[0] }));
  const scheduled = all.filter((c) => c.next);
  const others = all.filter((c) => !c.next);
  const grid = (list: typeof all) => <Box component="ul" sx={cardGrid}>{list.map(({ course, next }) => <li key={course.id}><CourseCard course={toCard(course)} extra={next && `最近 ${sessionWhen(next)}`} /></li>)}</Box>;
  return (
    <>
      <PageHeader index="CLASSES" title="課程" en="make something by hand"><p style={{ margin: 0 }}>零基礎也能完成。先看已排定的場次，或揪團許願想上的課。</p></PageHeader>
      <Wrap sx={secPadding}>
        {!all.length && <ContentMessage error={courses ? null : 'unavailable'} empty="課程準備中，歡迎用 LINE 詢問。" />}
        {scheduled.length > 0 && <Box component="section" sx={{ mb: others.length ? 9 : 0 }}><SectionTitle title="已排定場次">可以直接線上預約。</SectionTitle>{grid(scheduled)}</Box>}
        {others.length > 0 && <Box component="section"><SectionTitle title="許願開課">目前沒有排定場次，用 LINE 告訴我們想上的日期和人數。</SectionTitle>{grid(others)}</Box>}
      </Wrap>
    </>
  );
}
