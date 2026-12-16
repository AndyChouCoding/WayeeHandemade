import Box from '@mui/material/Box';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { site } from '@/data/site';
import type { NavItem } from '@/lib/site-server';
import type { SiteContentValue } from '@/server/site';
import { fonts } from '@/theme/tokens';
import Wrap from './Wrap';

const footLinkSx = { minHeight: 40, display: 'flex', alignItems: 'center' } as const;
const external = { component: 'a' as const, target: '_blank', rel: 'noopener noreferrer' };

export default function Footer({ nav, links, shopNotice }: { nav: NavItem[]; links: SiteContentValue['links']; shopNotice: boolean }) {
  const social = [['LINE 官方帳號', links.line], ['Instagram', links.instagram || site.instagram], ['Facebook', links.facebook]].filter(([, href]) => href) as [string, string][];
  return (
    <Box component="footer" sx={{ borderTop: 1, borderColor: 'sky.line', bgcolor: 'sky.paper' }}>
      <Wrap sx={{ pt: '56px', pb: '28px', display: 'flex', flexDirection: 'column', gap: '40px' }}>
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, minmax(0,1fr))', md: 'minmax(0,2fr) repeat(2, minmax(0,1fr)) minmax(0,1.4fr)' }, gap: { xs: '32px 24px', sm: '40px' } }}>
          <Stack sx={{ gap: 1, gridColumn: { xs: '1 / -1', md: 'auto' } }}>
            <Box component="span" sx={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <Box component="img" src="/images/logo-black.png" alt="" width={56} height={56} sx={{ objectFit: 'contain' }} />
              <Box component="span" sx={{ fontFamily: fonts.serif, fontSize: 22, fontWeight: 600, letterSpacing: '.08em' }}>{site.name}</Box>
            </Box>
            <Link href={links.map || site.map} {...external} sx={{ fontSize: 15, textDecoration: 'underline', textUnderlineOffset: 4, alignSelf: 'flex-start' }}>{site.address}</Link>
            <Typography sx={{ fontSize: 14, color: 'sky.muted' }}>{site.hours}</Typography>
          </Stack>

          <Stack component="nav" aria-label="頁尾選單" sx={{ fontSize: 15 }}>
            <Typography sx={{ fontWeight: 500, mb: 0.5 }}>網站</Typography>
            {nav.filter((n) => !n.external).map((item) => <Link key={item.href} href={item.href} sx={footLinkSx}>{item.label}</Link>)}
          </Stack>

          <Stack sx={{ fontSize: 15 }}>
            <Typography sx={{ fontWeight: 500, mb: 0.5 }}>聯絡我們</Typography>
            {social.map(([label, href]) => <Link key={label} href={href} {...external} sx={footLinkSx}>{label}</Link>)}
            {links.shop && <Link href={links.shop} {...external} sx={footLinkSx}>線上商城</Link>}
          </Stack>

          <Stack sx={{ fontSize: 15, gridColumn: { xs: '1 / -1', md: 'auto' } }}>
            <Typography sx={{ fontWeight: 500, mb: 0.5 }}>預約</Typography>
            <Link href="/booking" sx={footLinkSx}>查看課表與預約</Link>
            <Link href="/booking/manage" sx={footLinkSx}>查詢或取消預約</Link>
            <Link href="/booking#faq" sx={footLinkSx}>常見問題</Link>
          </Stack>
        </Box>

        <Box sx={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: '4px 24px', fontSize: 13, color: 'sky.muted', borderTop: 1, borderColor: 'sky.line', pt: 2 }}>
          <Box component="span" sx={footLinkSx}>© 2026 {site.name} Wayee Studio</Box>
          <Box component="span" sx={{ display: 'flex', flexWrap: 'wrap', gap: '0 20px', '& a': { ...footLinkSx, color: 'sky.muted', textDecoration: 'underline' } }}>
            {shopNotice && <Link href="/shop#notice">購物須知</Link>}
            <Link href="/refund-policy">付款與退款政策</Link>
            <Link href="/privacy">隱私權政策</Link>
            <Link href="/admin">商家後台</Link>
          </Box>
        </Box>
      </Wrap>
    </Box>
  );
}
