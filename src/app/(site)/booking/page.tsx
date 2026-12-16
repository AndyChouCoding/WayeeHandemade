import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import type { Metadata } from 'next';
import BookingExperience from '@/components/booking/BookingExperience';
import Faq from '@/components/booking/Faq';
import ClassCalendar from '@/components/classes/ClassCalendar';
import ContentMessage from '@/components/ContentMessage';
import MoreLink from '@/components/MoreLink';
import PageHeader from '@/components/PageHeader';
import Split from '@/components/Split';
import Wrap, { secPadding } from '@/components/Wrap';
import { getSchedule, getSiteView } from '@/lib/site-server';

export const metadata: Metadata = { title: '預約' };

export default async function BookingPage({ searchParams }: { searchParams: Promise<{ service?: string }> }) {
  const [{ service }, schedule, site] = await Promise.all([searchParams, getSchedule(), getSiteView()]);
  return (
    <>
      <PageHeader index="BOOKING" title="預約" en="make time for your hands">
        <p style={{ margin: 0 }}>選一堂喜歡的課，留一段時間給雙手。</p>
        <MoreLink href="/booking/manage" sx={{ alignSelf: 'flex-start' }}>查詢或取消已有預約</MoreLink>
      </PageHeader>

      <Wrap component="section" aria-label="課表" sx={{ ...secPadding, pt: { xs: 4, sm: 6 } }}>
        {schedule ? <ClassCalendar schedule={schedule} line={site.line} /> : <ContentMessage error="unavailable" empty="" />}
      </Wrap>

      {/* Services booked by teacher and time; absent when the studio offers none. */}
      <BookingExperience initialServiceId={service} />

      {/* FAQ */}
      <Wrap component="section" sx={secPadding}>
        <Split>
          <Stack sx={{ gap: '20px' }}>
            <Typography variant="idx">FAQ</Typography>
            <Typography variant="sectionTitle" sx={{ letterSpacing: '.12em' }}>常見問題</Typography>
          </Stack>
          <Faq />
        </Split>
      </Wrap>
    </>
  );
}
