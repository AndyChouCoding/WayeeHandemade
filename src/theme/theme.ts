'use client';

import { createTheme } from '@mui/material/styles';
import NextLink from 'next/link';
import type { CSSProperties } from 'react';
import { fonts, sky } from './tokens';

export { fonts, sky };

declare module '@mui/material/styles' {
  interface Palette {
    sky: typeof sky;
  }
  interface PaletteOptions {
    sky?: typeof sky;
  }
  interface TypographyVariants {
    idx: CSSProperties;
    en: CSSProperties;
    sectionTitle: CSSProperties;
  }
  interface TypographyVariantsOptions {
    idx?: CSSProperties;
    en?: CSSProperties;
    sectionTitle?: CSSProperties;
  }
}

declare module '@mui/material/Typography' {
  interface TypographyPropsVariantOverrides {
    idx: true;
    en: true;
    sectionTitle: true;
  }
}

const theme = createTheme({
  // Design breakpoints: max-width 760px (mobile) and 1000px (tablet)
  breakpoints: {
    values: { xs: 0, sm: 761, md: 1001, lg: 1200, xl: 1536 },
  },
  palette: {
    mode: 'light',
    primary: { main: sky.accent, contrastText: sky.bg },
    text: { primary: sky.ink, secondary: sky.muted },
    background: { default: sky.bg, paper: sky.paper },
    divider: sky.line,
    sky,
  },
  shape: { borderRadius: 10 },
  typography: {
    fontFamily: fonts.sans,
    fontWeightLight: 300,
    fontWeightRegular: 400,
    body1: { fontSize: 16, lineHeight: 1.9, fontWeight: 400 },
    body2: { fontSize: 14, lineHeight: 1.8, fontWeight: 400 },
    idx: {
      fontFamily: fonts.en,
      fontSize: 15,
      letterSpacing: '.24em',
      color: sky.muted,
    },
    en: {
      fontFamily: fonts.en,
      fontStyle: 'italic',
      letterSpacing: '.06em',
    },
    sectionTitle: {
      fontFamily: fonts.serif,
      fontSize: 'clamp(1.65rem, 3.2vw, 2.25rem)',
      fontWeight: 600,
      letterSpacing: '.06em',
      lineHeight: 1.45,
      margin: 0,
    },
  },
  components: {
    MuiCssBaseline: {
      styleOverrides: {
        body: { backgroundColor: sky.bg, color: sky.ink, fontWeight: 400, lineHeight: 1.7, letterSpacing: 'normal' },
        a: { color: sky.ink },
        'a:hover': { color: sky.accent },
        'a:focus-visible, button:focus-visible, input:focus-visible, textarea:focus-visible, select:focus-visible': { outline: `2px solid ${sky.accent}`, outlineOffset: 3 },
      },
    },
    MuiTypography: {
      defaultProps: {
        variantMapping: { idx: 'span', en: 'span', sectionTitle: 'h2' },
      },
    },
    MuiButtonBase: {
      defaultProps: { disableRipple: true, LinkComponent: NextLink },
    },
    MuiLink: {
      // Route every MUI Link through next/link
      defaultProps: { underline: 'none', color: 'inherit', component: NextLink },
    },
  },
});

export default theme;
