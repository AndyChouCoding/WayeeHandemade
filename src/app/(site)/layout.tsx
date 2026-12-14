import Box from '@mui/material/Box';
import CssBaseline from '@mui/material/CssBaseline';
import { ThemeProvider } from '@mui/material/styles';
import type { ReactNode } from 'react';
import Footer from '@/components/Footer';
import Header from '@/components/Header';
import theme from '@/theme/theme';

/** The public storefront: header, footer and the 晴空 theme. */
export default function SiteLayout({ children }: { children: ReactNode }) {
  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <Box sx={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
        <Header />
        <Box component="main" sx={{ flex: '1 0 auto' }}>
          {children}
        </Box>
        <Footer />
      </Box>
    </ThemeProvider>
  );
}
