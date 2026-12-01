'use client';

import { createTheme } from '@mui/material/styles';

// 晴空 design tokens and next/font variables shared with the storefront (src/theme/theme.ts), which
// also declares the `sky` palette and the idx/en/sectionTitle typography variants.
import { fonts, sky } from '@/theme/theme';

export { fonts, sky };

const theme = createTheme({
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
  shape: { borderRadius: 0 },
  typography: {
    fontFamily: fonts.sans,
    fontWeightLight: 300,
    fontWeightRegular: 300,
    body1: { fontSize: 15, lineHeight: 1.9, fontWeight: 300 },
    body2: { fontSize: 14, lineHeight: 1.8, fontWeight: 300 },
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
      fontSize: 28,
      fontWeight: 400,
      letterSpacing: '.16em',
      lineHeight: 1.6,
      margin: 0,
    },
  },
  components: {
    MuiCssBaseline: {
      styleOverrides: {
        body: { backgroundColor: sky.bg, color: sky.ink, fontWeight: 300 },
      },
    },
    MuiTypography: {
      defaultProps: {
        variantMapping: { idx: 'span', en: 'span', sectionTitle: 'h2' },
      },
    },
    MuiButtonBase: {
      defaultProps: { disableRipple: true },
    },
    MuiButton: {
      styleOverrides: {
        root: { borderRadius: 0, fontWeight: 300, letterSpacing: '.16em', boxShadow: 'none' },
      },
    },
    MuiPaper: {
      defaultProps: { elevation: 0 },
      styleOverrides: { root: { border: `1px solid ${sky.line}` } },
    },
    MuiTableCell: {
      styleOverrides: {
        root: { borderColor: sky.line, fontWeight: 300 },
        head: { color: sky.muted, fontSize: 13, letterSpacing: '.16em' },
      },
    },
    MuiOutlinedInput: {
      styleOverrides: {
        root: { backgroundColor: sky.paper },
        notchedOutline: { borderColor: sky.line },
      },
    },
  },
});

export default theme;
