'use client';

import CssBaseline from '@mui/material/CssBaseline';
import { ThemeProvider } from '@mui/material/styles';
import { useSyncExternalStore } from 'react';
import App from './App';
import { SessionProvider } from './session';
import theme from './theme';

const subscribe = () => () => {};

/**
 * The admin is a client-only app (it reads the URL hash and its session cookie through the API), so it
 * renders after hydration; the server sends only the shell.
 */
export default function AdminRoot() {
  const mounted = useSyncExternalStore(subscribe, () => true, () => false);
  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      {mounted && (
        <SessionProvider>
          <App />
        </SessionProvider>
      )}
    </ThemeProvider>
  );
}
