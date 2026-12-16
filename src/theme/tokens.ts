// A plain module: server components cannot read values exported from the 'use client' theme.

// Warm palette of the studio's previous website (cream, berry red, sage), replacing the original
// 晴空 blues. The token names are unchanged: every page and the admin read them from here.
export const sky = {
  bg: '#F7F3EE',
  bgSoft: '#F1EAE2',
  paper: '#FFFCF8',
  paperDeep: '#EADFD5',
  line: '#DDD0C6',
  ink: '#37302D',
  accent: '#A8454B',
  muted: '#6B5F5C',
  body: '#4A413D',
  sub: '#4A413D',
  blush: '#F3E1DD',
  sage: '#E1EAE2',
} as const;

export const fonts = {
  sans: "var(--font-sans), 'Noto Sans TC', system-ui, sans-serif",
  serif: "var(--font-serif), 'Noto Serif TC', serif",
  en: "var(--font-en), 'Cormorant Garamond', serif",
} as const;
