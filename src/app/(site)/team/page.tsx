import Box from '@mui/material/Box';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import type { Metadata } from 'next';
import ContentImage from '@/components/ContentImage';
import ContentMessage from '@/components/ContentMessage';
import LineButton from '@/components/LineButton';
import MarkdownContent from '@/components/MarkdownContent';
import PageHeader from '@/components/PageHeader';
import Wrap, { secPadding } from '@/components/Wrap';
import { getSiteView } from '@/lib/site-server';
import { fonts } from '@/theme/tokens';

export const metadata: Metadata = { title: '認識我們' };

export default async function TeamPage() {
  const site = await getSiteView();
  return (
    <>
      <PageHeader index="TEACHERS" title="認識我們" en="hello"><p style={{ margin: 0 }}>一起用手作，為生活加一點溫度。</p></PageHeader>
      <Wrap sx={secPadding}>
        {!site.team.length && <ContentMessage error={null} empty="老師介紹整理中。" />}
        <Box component="ul" sx={{ m: 0, p: 0, listStyle: 'none', display: 'grid', gridTemplateColumns: { xs: 'minmax(0,1fr)', md: 'repeat(3, minmax(0,1fr))' }, gap: { xs: 5, md: 4 } }}>
          {site.team.map((t) => (
            <Box component="li" key={t.name} sx={{ bgcolor: 'sky.paper', border: 1, borderColor: 'sky.line', borderRadius: '14px', overflow: 'hidden' }}>
              <ContentImage url={site.image(t.imageId)} alt={`${t.name} 老師`} ratio="1 / 1" />
              <Stack sx={{ p: 3, gap: 0.5 }}>
                <Box component="h2" sx={{ m: 0, fontFamily: fonts.serif, fontSize: 24, fontWeight: 600 }}>{t.name}</Box>
                <Typography sx={{ color: 'sky.accent', fontWeight: 500 }}>{t.skill}</Typography>
                <MarkdownContent text={t.bio} />
                {t.instagram && <Link href={t.instagram} component="a" target="_blank" rel="noopener noreferrer" sx={{ minHeight: 44, display: 'inline-flex', alignItems: 'center', textDecoration: 'underline' }}>Instagram @{t.instagramName || t.name}</Link>}
              </Stack>
            </Box>
          ))}
        </Box>
        <Box sx={{ textAlign: 'center', mt: 6 }}><LineButton solid href="/booking">看課表與預約</LineButton></Box>
      </Wrap>
    </>
  );
}
