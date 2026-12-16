import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import type { ReactNode } from 'react';

/** Section heading of the class pages: serif title and one line of guidance. */
export default function SectionTitle({ title, children, center }: { title: string; children?: ReactNode; center?: boolean }) {
  return (
    <Stack sx={{ gap: '8px', mb: { xs: 3, sm: 4 }, ...(center && { textAlign: 'center', alignItems: 'center' }) }}>
      <Typography variant="sectionTitle">{title}</Typography>
      {children && <Typography sx={{ color: 'sky.muted' }}>{children}</Typography>}
    </Stack>
  );
}
