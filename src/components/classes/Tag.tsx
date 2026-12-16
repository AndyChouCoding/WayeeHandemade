import Box from '@mui/material/Box';
import type { ReactNode } from 'react';

export default function Tag({ children }: { children: ReactNode }) {
  return <Box component="span" sx={{ px: '10px', py: '2px', borderRadius: '99px', bgcolor: 'sky.sage', color: '#2F4A38', fontSize: 13, lineHeight: 1.6 }}>{children}</Box>;
}
