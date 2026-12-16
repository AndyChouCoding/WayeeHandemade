'use client';

import Alert from '@mui/material/Alert';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import Link from '@mui/material/Link';
import { site } from '@/data/site';
import LineButton from '../LineButton';
import Wrap, { secPadding } from '../Wrap';
import BookingForm from './BookingForm';
import { useCatalog } from './useCatalog';

export default function BookingExperience({ initialServiceId }: { initialServiceId?: string }) {
  const { data, error, retry } = useCatalog();
  if (error) return <Wrap sx={secPadding}><Stack spacing={2} sx={{ alignItems: 'flex-start' }}><Alert severity="warning">{error}</Alert><LineButton onClick={retry}>重新載入服務</LineButton><Typography>也可以透過 <Link href={site.line}>LINE</Link> 或 <Link href={site.instagram}>Instagram</Link> 聯絡工作室。</Typography></Stack></Wrap>;
  if (!data) return <Wrap sx={secPadding}><Typography role="status">正在載入預約服務…</Typography></Wrap>;
  if (!data.services.length) return null;
  return <BookingForm catalog={data} preferredServiceId={initialServiceId} />;
}
