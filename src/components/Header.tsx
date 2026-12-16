'use client';

import Box from '@mui/material/Box';
import Collapse from '@mui/material/Collapse';
import IconButton from '@mui/material/IconButton';
import Link from '@mui/material/Link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { site } from '@/data/site';
import type { NavItem } from '@/lib/site-server';
import { fonts } from '@/theme/tokens';
import Wrap from './Wrap';

/** Read by screen readers only. */
const visuallyHidden = { position: 'absolute', width: '1px', height: '1px', overflow: 'hidden', clipPath: 'inset(50%)', whiteSpace: 'nowrap' } as const;
const navLinkSx = {
  minHeight: 44,
  display: 'inline-flex',
  alignItems: 'center',
  borderBottom: '2px solid transparent',
  '&:hover, &[aria-current="page"]': { borderBottomColor: 'sky.accent' },
} as const;

export default function Header({ nav, festive }: { nav: NavItem[]; festive: boolean }) {
  const pathname = usePathname();
  const [menu, setMenu] = useState(false);
  const isActive = (href: string) => (href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`));
  const linkProps = (item: NavItem) => (item.external
    ? { component: 'a' as const, target: '_blank', rel: 'noopener noreferrer' }
    : { 'aria-current': isActive(item.href) ? ('page' as const) : undefined });
  const label = (item: NavItem) => <>{item.label}{item.external && <><Box component="span" aria-hidden="true" sx={{ ml: '4px', fontSize: 12 }}>↗</Box><Box component="span" sx={visuallyHidden}>（另開視窗）</Box></>}</>;

  return (
    <Box component="header" sx={{ position: 'sticky', top: 0, zIndex: 20, bgcolor: 'rgba(247,243,238,0.97)', borderBottom: 1, borderColor: 'sky.line' }}>
      <Wrap component="nav" aria-label="主選單" sx={{ py: '10px', display: 'flex', alignItems: 'center', gap: { xs: '16px', md: '24px' } }}>
        <Link href="/" sx={{ display: 'flex', alignItems: 'center', gap: '10px', mr: 'auto' }}>
          <Box component="img" src={festive ? '/images/logo-christmas.png' : '/images/logo-black.png'} alt={`${site.name} logo`} width={52} height={52} sx={{ objectFit: 'contain', flexShrink: 0 }} />
          <Box component="span" sx={{ display: 'flex', flexDirection: 'column', lineHeight: 1.3 }}>
            <Box component="span" sx={{ fontFamily: fonts.serif, fontSize: 20, fontWeight: 600, letterSpacing: '.08em', whiteSpace: 'nowrap' }}>{site.name}</Box>
            <Box component="span" sx={{ fontSize: 12, letterSpacing: '.1em', color: 'sky.muted' }}>Wayee Studio</Box>
          </Box>
        </Link>

        <Box sx={{ display: { xs: 'none', md: 'flex' }, gap: '24px', fontSize: 15, letterSpacing: '.06em' }}>
          {nav.map((item) => <Link key={item.href} href={item.href} {...linkProps(item)} sx={navLinkSx}>{label(item)}</Link>)}
        </Box>

        <IconButton
          onClick={() => setMenu((v) => !v)}
          aria-label={menu ? '關閉選單' : '開啟選單'}
          aria-expanded={menu}
          sx={{ display: { xs: 'inline-flex', md: 'none' }, width: 44, height: 44, color: 'sky.ink', '&:hover': { bgcolor: 'transparent' } }}
        >
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
            <path d={menu ? 'M6 6l12 12M18 6L6 18' : 'M4 7h16M4 12h16M4 17h16'} />
          </svg>
        </IconButton>
      </Wrap>

      <Collapse in={menu} unmountOnExit sx={{ display: { md: 'none' } }}>
        <Wrap sx={{ display: 'flex', flexDirection: 'column', pb: '16px', fontSize: 16 }}>
          {[{ label: '首頁', href: '/' }, ...nav].map((item: NavItem) => (
            <Link key={item.href} href={item.href} {...linkProps(item)} onClick={() => setMenu(false)} sx={{ minHeight: 52, display: 'flex', alignItems: 'center', borderTop: 1, borderColor: 'sky.line', '&[aria-current="page"]': { color: 'sky.accent', fontWeight: 500 } }}>
              {label(item)}
            </Link>
          ))}
        </Wrap>
      </Collapse>
    </Box>
  );
}
