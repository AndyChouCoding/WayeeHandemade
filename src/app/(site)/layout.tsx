import Box from '@mui/material/Box';
import CssBaseline from '@mui/material/CssBaseline';
import { ThemeProvider } from '@mui/material/styles';
import type { ReactNode } from 'react';
import Footer from '@/components/Footer';
import Header from '@/components/Header';
import { getSiteView } from '@/lib/site-server';
import theme from '@/theme/theme';

// The menu, links and seasonal logo come from the database.
export const dynamic = 'force-dynamic';

/** The public storefront: header, footer and the site theme. */
export default async function SiteLayout({ children }: { children: ReactNode }) {
  const view = await getSiteView();
  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <Box sx={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
        <Header nav={view.nav} festive={view.seasonal === 'christmas'} />
        <Box component="main" sx={{ flex: '1 0 auto' }}>
          {children}
        </Box>
        <Footer nav={view.nav} links={{ ...view.links, line: view.line }} shopNotice={view.hasProducts} />
      </Box>
    </ThemeProvider>
  );
}
