import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import type { Metadata } from 'next';
import { site } from '@/data/site';
import LineButton from '@/components/LineButton';
import PageHeader from '@/components/PageHeader';
import Split from '@/components/Split';
import WorksGallery from '@/components/works/WorksGallery';
import Wrap, { secPadding } from '@/components/Wrap';

export const metadata: Metadata = { title: '作品' };

export default function WorksPage() {
  return (
    <>
      <PageHeader index="WORKS" title="作品" en="works & pieces">
        <p style={{ margin: 0 }}>收錄工作室的羊毛氈、點點畫與共同創作，也記下每一次慢慢完成作品的過程。</p>
      </PageHeader>

      <Wrap component="section" sx={secPadding}>
        <WorksGallery />
      </Wrap>

      <Box component="section" sx={{ bgcolor: 'sky.bgSoft', borderTop: 1, borderColor: 'sky.line' }}>
        <Wrap sx={secPadding}>
          <Split sx={{ alignItems: 'center' }}>
            <Stack sx={{ gap: '20px' }}>
              <Typography variant="idx">CUSTOM</Typography>
              <Typography variant="sectionTitle" sx={{ letterSpacing: '.12em' }}>
                想要一件
                <br />
                只屬於你的？
              </Typography>
            </Stack>
            <Stack sx={{ gap: 4, alignItems: 'flex-start' }}>
              <Typography sx={{ color: 'sky.body' }}>告訴我們喜歡的顏色、主題與使用情境，工作室會再確認合適的做法、費用與製作時間。</Typography>
              <LineButton href={site.line}>透過 LINE 詢問客製作品 <span aria-hidden="true">→</span></LineButton>
            </Stack>
          </Split>
        </Wrap>
      </Box>
    </>
  );
}
