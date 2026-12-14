import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { createContext, useContext, type ReactNode } from 'react';

type Props = { index: string; title: ReactNode; action?: ReactNode };

/** The page's position in the menu (1-based), so headings number themselves "02 — MEMBERS". */
export const PageNumberContext = createContext<number | null>(null);

/** Section index + serif title, with an optional action on the right (晴空 `.sec-head`). */
export default function SectionHeading({ index: label, title, action }: Props) {
  const number = useContext(PageNumberContext);
  const index = number === null ? label : `${String(number).padStart(2, '0')} — ${label}`;
  return (
    <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 2, flexWrap: 'wrap', mb: 4 }}>
      <Stack sx={{ gap: '10px' }}>
        <Typography variant="idx">{index}</Typography>
        <Typography variant="sectionTitle">{title}</Typography>
      </Stack>
      {action}
    </Box>
  );
}
