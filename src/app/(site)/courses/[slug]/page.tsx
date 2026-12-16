import Box from '@mui/material/Box';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import CourseGallery from '@/components/classes/CourseGallery';
import CourseSessions from '@/components/classes/CourseSessions';
import Tag from '@/components/classes/Tag';
import ContentMessage from '@/components/ContentMessage';
import LineButton from '@/components/LineButton';
import MarkdownContent from '@/components/MarkdownContent';
import Wrap from '@/components/Wrap';
import { site } from '@/data/site';
import { sessionsOf } from '@/lib/classes';
import { getCourses, getSchedule, getSiteView } from '@/lib/site-server';
import { classPriceLabel } from '@/shared/classes';
import { fonts } from '@/theme/tokens';

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const course = (await getCourses())?.find((c) => c.slug === slug);
  return course ? { title: course.name, description: course.note || course.description.slice(0, 120) } : { title: '課程' };
}

export default async function CoursePage({ params }: Props) {
  const { slug } = await params;
  const [courses, schedule, view] = await Promise.all([getCourses(), getSchedule(), getSiteView()]);
  if (!courses) return <Wrap sx={{ py: 8 }}><ContentMessage error="unavailable" empty="" /></Wrap>;
  const course = courses.find((c) => c.slug === slug);
  if (!course) notFound();
  const sessions = sessionsOf(schedule?.sessions ?? [], slug);
  const facts = [['費用', classPriceLabel(course)], ['耗時', course.duration], ['技法', course.technique], ['對象', course.audience], ['名額', sessions.length ? '' : course.groupSize]].filter(([, v]) => v);

  return (
    <Wrap sx={{ pt: { xs: 2, md: 4 }, pb: { xs: 8, md: 12 } }}>
      <Box component="nav" aria-label="目前位置" sx={{ fontSize: 14, mb: 2, display: 'flex', gap: 1, '& a': { minHeight: 44, display: 'inline-flex', alignItems: 'center', textDecoration: 'underline' }, alignItems: 'center' }}>
        <Link href="/courses">課程</Link><span aria-hidden="true">／</span><span aria-current="page">{course.name}</span>
      </Box>
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0,1fr)', md: 'repeat(2, minmax(0,1fr))' }, gap: { xs: 4, md: 7 }, alignItems: 'start' }}>
        <CourseGallery name={course.name} images={course.images.map((i) => i.url)} />
        <Stack sx={{ gap: 2.5 }}>
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>{course.tags.map((t) => <Tag key={t}>{t}</Tag>)}</Box>
          <Box component="h1" sx={{ m: 0, fontFamily: fonts.serif, fontWeight: 600, fontSize: { xs: 28, sm: 36 }, lineHeight: 1.4 }}>{course.name}</Box>
          {course.note && <Typography sx={{ fontSize: 17, color: 'sky.muted' }}>{course.note}</Typography>}
          <Box component="dl" sx={{ m: 0, borderBottom: 1, borderColor: 'sky.line', '& > div': { display: 'grid', gridTemplateColumns: '64px minmax(0,1fr)', gap: 2, py: '12px', borderTop: 1, borderColor: 'sky.line' }, '& dt': { color: 'sky.muted' }, '& dd': { m: 0 } }}>
            {facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
            <div><dt>地點</dt><dd><Link href={view.links.map || site.map} component="a" target="_blank" rel="noopener noreferrer" sx={{ textDecoration: 'underline' }}>{site.address}</Link></dd></div>
          </Box>
          <Box id="book" sx={{ scrollMarginTop: 90 }}>
            {schedule && sessions.length > 0
              ? <CourseSessions sessions={sessions} today={schedule.today} slug={slug} cancelCutoffMinutes={schedule.cancelCutoffMinutes} line={view.line} />
              : <Stack sx={{ gap: 1.5, alignItems: 'flex-start' }}>
                <Typography>{course.wish ? '揪滿成團人數就開課，用 LINE 告訴我們想上的日期和人數。' : '這堂課目前沒有開放的場次，想上課請用 LINE 告訴我們。'}</Typography>
                <LineButton solid external href={view.line}>{course.wish ? '用 LINE 許願開課' : '用 LINE 詢問'}</LineButton>
              </Stack>}
          </Box>
        </Stack>
      </Box>
      {course.description && <Box component="section" sx={{ mt: { xs: 6, md: 9 }, maxWidth: 760 }}><Typography variant="sectionTitle" sx={{ fontSize: 26 }}>課程說明</Typography><MarkdownContent text={course.description} /></Box>}
    </Wrap>
  );
}
