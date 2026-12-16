import Box from '@mui/material/Box';
import Link from '@mui/material/Link';
import type { CourseCardData } from '@/lib/site-server';
import { fonts } from '@/theme/tokens';
import ContentImage from '../ContentImage';
import Tag from './Tag';

export const cardGrid = { display: 'grid', gridTemplateColumns: { xs: 'repeat(2, minmax(0,1fr))', md: 'repeat(4, minmax(0,1fr))' }, gap: { xs: '14px', sm: '24px' }, m: 0, p: 0, listStyle: 'none' } as const;

export default function CourseCard({ course, extra }: { course: CourseCardData; extra?: string }) {
  return (
    <Link href={`/courses/${course.slug}`} sx={{ display: 'flex', flexDirection: 'column', height: '100%', borderRadius: '14px', overflow: 'hidden', bgcolor: 'sky.paper', border: 1, borderColor: 'sky.line', transition: 'box-shadow .2s', '&:hover': { boxShadow: '0 10px 28px rgba(60,40,30,.14)' } }}>
      <ContentImage url={course.image} alt="" ratio="1 / 1" />
      <Box sx={{ p: { xs: '12px', sm: '16px' }, display: 'flex', flexDirection: 'column', gap: '6px', flex: 1 }}>
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>{course.tags.slice(0, 2).map((t) => <Tag key={t}>{t}</Tag>)}</Box>
        <Box component="h3" sx={{ m: 0, fontFamily: fonts.serif, fontWeight: 600, fontSize: { xs: 16, sm: 18 }, lineHeight: 1.45 }}>{course.name}</Box>
        {course.note && <Box component="span" sx={{ fontSize: 14, color: 'sky.muted', lineHeight: 1.6 }}>{course.note}</Box>}
        <Box component="span" sx={{ mt: 'auto', pt: '4px', fontSize: 14, lineHeight: 1.6 }}>{course.priceLabel}</Box>
        {extra && <Box component="span" sx={{ fontSize: 14, color: 'sky.accent', fontWeight: 500 }}>{extra}</Box>}
      </Box>
    </Link>
  );
}
