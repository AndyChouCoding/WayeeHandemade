import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import type { ReactNode } from 'react';
import { fonts } from '../theme';

/** Centered card with the studio logo, used by the signed-out pages. */
export default function AuthCard({ children }: { children: ReactNode }) {
  return (
    <Box sx={{ minHeight: '100vh', display: 'grid', placeItems: 'center', px: 2 }}>
      <Box sx={{ width: '100%', maxWidth: 420 }}>
        <Stack sx={{ alignItems: 'center', gap: 2, mb: 5 }}>
          <Box
            component="img"
            src="/images/logo.jpg"
            alt="微雨漫作 logo"
            sx={{ width: 72, height: 72, borderRadius: '50%', objectFit: 'cover', border: 1, borderColor: 'sky.line' }}
          />
          <Typography sx={{ fontFamily: fonts.serif, fontSize: 24, fontWeight: 600, letterSpacing: '.32em' }}>微雨漫作</Typography>
          <Typography variant="en" sx={{ color: 'sky.muted' }}>
            studio admin
          </Typography>
        </Stack>
        {children}
      </Box>
    </Box>
  );
}
