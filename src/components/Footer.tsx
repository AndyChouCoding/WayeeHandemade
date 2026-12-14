import Box from '@mui/material/Box';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import Image from 'next/image';
import { navItems, site } from '@/data/site';
import { fonts } from '@/theme/theme';
import Wrap from './Wrap';

const footLinkSx = { minHeight: 34, display: 'flex', alignItems: 'center' } as const;

export default function Footer() {
  return (
    <Box component="footer" sx={{ borderTop: 1, borderColor: 'sky.ink' }}>
      <Wrap sx={{ pt: '80px', pb: '36px', display: 'flex', flexDirection: 'column', gap: '64px' }}>
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: {
              xs: 'minmax(0,1fr)',
              sm: 'repeat(2, minmax(0,1fr))',
              md: 'minmax(0,2fr) repeat(2, minmax(0,1fr)) minmax(0,2fr)',
            },
            gap: { xs: '36px', sm: '48px' },
          }}
        >
          <Stack sx={{ gap: 2 }}>
            <Box component="span" sx={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
              <Box
                component={Image}
                src="/images/logo.jpg"
                alt=""
                width={56}
                height={56}
                sx={{ borderRadius: '50%', objectFit: 'cover', border: 1, borderColor: 'sky.line' }}
              />
              <Box component="span" sx={{ fontFamily: fonts.serif, fontSize: 24, letterSpacing: '.32em' }}>
                {site.name}
              </Box>
            </Box>
            <Typography variant="en" sx={{ fontSize: 15, color: 'sky.muted' }}>
              {site.enName}
            </Typography>
            <Typography sx={{ fontSize: 14, lineHeight: 2, color: 'sky.body' }}>
              {site.address}
              <br />
              營業時間：{site.hours}
            </Typography>
          </Stack>

          <Stack sx={{ gap: '4px', fontSize: 14, letterSpacing: '.16em' }}>
            <Typography variant="idx" sx={{ mb: 1 }}>MENU</Typography>
            {navItems.map((item) => (
              <Link key={item.href} href={item.href} sx={footLinkSx}>
                {item.label}
              </Link>
            ))}
          </Stack>

          <Stack sx={{ gap: '4px', fontSize: 14, letterSpacing: '.1em' }}>
            <Typography variant="idx" sx={{ mb: 1 }}>CONTACT</Typography>
            <Link href={site.instagram} sx={footLinkSx}>Instagram</Link>
            <Link href={site.line} sx={footLinkSx}>LINE</Link>
            <Box component="span" sx={{ ...footLinkSx, color: 'sky.muted' }}>{site.account}</Box>
          </Stack>

          <Stack sx={{ gap: '14px' }}>
            <Typography variant="idx">BOOKING</Typography>
            <Typography sx={{ fontSize: 14, lineHeight: 1.9, color: 'sky.body' }}>手作課程可線上選時段。客製作品與團體需求請私訊工作室。</Typography>
            <Link href="/booking" sx={{ ...footLinkSx, borderBottom: 1, alignSelf: 'flex-start' }}>查看預約時段 →</Link>
            <Link href={site.line} sx={footLinkSx}>客製／團體詢問 →</Link>
          </Stack>
        </Box>

        <Box
          sx={{
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            gap: '10px 24px',
            fontSize: 12,
            letterSpacing: '.16em',
            color: 'sky.muted',
            borderTop: 1,
            borderColor: 'sky.line',
            pt: 3,
          }}
        >
          <span>© 2026 {site.name} {site.enName}</span>
          <Box component="span" sx={{ display: 'flex', flexWrap: 'wrap', gap: '6px 24px', '& a': { color: 'sky.muted', textDecoration: 'underline' } }}>
            <Link href="/booking#faq">常見問題</Link>
            <Link href="/shop#notice">購物須知</Link>
            <Link href="/refund-policy">付款與退款政策</Link>
            <Link href="/privacy">隱私權政策</Link>
            <Link href="/admin">商家後台</Link>
          </Box>
        </Box>
      </Wrap>
    </Box>
  );
}
