'use client';

import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import Typography from '@mui/material/Typography';
import type { Permission } from '@/shared';
import { useEffect, useState } from 'react';
import { api } from './api';
import { ROLE_LABELS } from './labels';
import AuditLogs from './pages/AuditLogs';
import Login from './pages/Login';
import ResetPassword from './pages/ResetPassword';
import Calendar from './pages/calendar/Calendar';
import Courses from './pages/Courses';
import Customers from './pages/Customers';
import Members from './pages/Members';
import Overview from './pages/Overview';
import Services from './pages/Services';
import ContentPage from './pages/Content';
import Sessions from './pages/Sessions';
import Settings from './pages/Settings';
import SitePage from './pages/Site';
import StaffPage from './pages/Staff';
import { PageNumberContext } from './components/SectionHeading';
import { useSession } from './session';
import { fonts } from './theme';

type Page = 'sessions' | 'courses' | 'site' | 'posts' | 'products' | 'overview' | 'calendar' | 'customers' | 'services' | 'staff' | 'settings' | 'members' | 'audit';
/** The menu. A page shows when the member's role has `permission`; the API enforces it, this only hides what would fail. */
const PAGES: { id: Page; label: string; permission: Permission }[] = [
  { id: 'overview', label: '商家資訊', permission: 'studio:read' },
  { id: 'sessions', label: '場次', permission: 'schedule:read' },
  { id: 'courses', label: '課程', permission: 'content:read' },
  { id: 'site', label: '網站內容', permission: 'content:read' },
  { id: 'calendar', label: '預約', permission: 'booking:read' },
  { id: 'customers', label: '顧客', permission: 'customer:read' },
  { id: 'services', label: '服務', permission: 'booking-service:read' },
  { id: 'staff', label: '員工', permission: 'staff:read' },
  { id: 'posts', label: '文章', permission: 'content:read' },
  { id: 'products', label: '商品', permission: 'content:read' },
  { id: 'settings', label: '設定', permission: 'settings:read' },
  { id: 'members', label: '成員', permission: 'member:read' },
  { id: 'audit', label: '操作紀錄', permission: 'audit:read' },
];

// The selected page lives in the URL hash (#/members), so reloads and the back button keep it.
const pageFromHash = (): Page => {
  const id = window.location.hash.replace(/^#\/?/, '');
  return PAGES.some((p) => p.id === id) ? (id as Page) : 'overview';
};

const DEFAULT_LOGO = '/images/logo.jpg';
const wrap = { maxWidth: 1080, mx: 'auto', px: { xs: 2, sm: 4 } } as const;

export default function App() {
  const { status, me, can, logout, reload } = useSession();
  const [page, setPage] = useState<Page>(pageFromHash);
  const [logoUrl, setLogoUrl] = useState(DEFAULT_LOGO);
  const signedIn = !!me;
  useEffect(() => {
    if (!signedIn) return;
    let active = true;
    const refresh = () => { void api.studioLogo().then((asset) => { if (active) setLogoUrl(asset?.url || DEFAULT_LOGO); }).catch(() => { if (active) setLogoUrl(DEFAULT_LOGO); }); };
    refresh();
    window.addEventListener('studio-logo-updated', refresh);
    return () => { active = false; window.removeEventListener('studio-logo-updated', refresh); };
  }, [signedIn]);
  useEffect(() => {
    const onHashChange = () => setPage(pageFromHash());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);
  // Reset links from email open /admin/reset-password#token=…, whatever the session state.
  const [resetting, setResetting] = useState(() => window.location.pathname === '/admin/reset-password');

  if (resetting) {
    return (
      <ResetPassword
        onDone={() => {
          history.replaceState(null, '', '/admin');
          setResetting(false);
        }}
      />
    );
  }

  if (status === 'loading') {
    return (
      <Box sx={{ minHeight: '100vh', display: 'grid', placeItems: 'center' }}>
        <CircularProgress size={28} />
      </Box>
    );
  }
  if (status === 'signed-out' || !me) return <Login />;

  const pages = PAGES.filter((p) => can(p.permission));
  const current = pages.some((p) => p.id === page) ? page : 'overview';

  return (
    <>
      <Box component="header" sx={{ position: 'sticky', top: 0, zIndex: 20, bgcolor: 'rgba(247,243,238,0.96)', borderBottom: 1, borderColor: 'sky.line' }}>
        <Box sx={{ ...wrap, py: '14px', display: 'flex', alignItems: 'center', gap: { xs: 2, sm: 4 }, flexWrap: 'wrap' }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: '14px', mr: 'auto' }}>
            <Box component="img" src={logoUrl} alt="" sx={{ width: 42, height: 42, borderRadius: '50%', objectFit: 'cover', border: 1, borderColor: 'sky.line' }} />
            <Box sx={{ display: 'flex', flexDirection: 'column' }}>
              <Typography sx={{ fontFamily: fonts.serif, fontSize: 18, fontWeight: 600, letterSpacing: '.28em', whiteSpace: 'nowrap' }}>
                {me.studio.name}
              </Typography>
              <Typography variant="en" sx={{ fontSize: 13, color: 'sky.muted' }}>
                studio admin
              </Typography>
            </Box>
          </Box>

          <Typography sx={{ fontSize: 13, color: 'sky.muted', letterSpacing: '.1em' }}>
            {me.name}・{ROLE_LABELS[me.role]}
          </Typography>
          <Button component="a" href="/" sx={{ color: 'sky.ink', fontSize: 13 }}>
            返回網站
          </Button>
          <Button onClick={() => void logout()} sx={{ color: 'sky.ink', fontSize: 13 }}>
            登出
          </Button>
        </Box>

        <Box component="nav" aria-label="後台選單" sx={{ ...wrap, display: 'flex', overflowX: 'auto', gap: 4, fontSize: 14, letterSpacing: '.22em' }}>
          {pages.map((p) => (
            <Box
              key={p.id}
              component="a"
              href={`#/${p.id}`}
              aria-current={current === p.id ? 'page' : undefined}
              sx={{
                color: 'inherit',
                textDecoration: 'none',
                minHeight: 44,
                display: 'inline-flex',
                alignItems: 'center',
                borderBottom: '1px solid transparent',
                '&:hover, &[aria-current="page"]': { borderBottomColor: 'sky.ink' },
                '&:focus-visible': { outline: '1px solid', outlineColor: 'sky.accent' },
              }}
            >
              {p.label}
            </Box>
          ))}
        </Box>
      </Box>

      <Box component="main" sx={{ ...wrap, py: { xs: 5, sm: 8 } }}>
        <PageNumberContext value={pages.findIndex((p) => p.id === current) + 1}>
          {current === 'overview' && <Overview onRenamed={() => void reload()} />}
          {current === 'sessions' && <Sessions />}
          {current === 'courses' && <Courses />}
          {current === 'site' && <SitePage />}
          {current === 'calendar' && <Calendar />}
          {current === 'customers' && <Customers />}
          {(current === 'posts' || current === 'products') && <ContentPage key={current} kind={current} />}
          {current === 'services' && <Services />}
          {current === 'staff' && <StaffPage />}
          {current === 'settings' && <Settings />}
          {current === 'members' && <Members />}
          {current === 'audit' && <AuditLogs />}
        </PageNumberContext>
      </Box>
    </>
  );
}
