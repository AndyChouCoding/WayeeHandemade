import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useEffect, useState, type FormEvent } from 'react';
import { api, type Studio } from '../api';
import ErrorText from '../components/ErrorText';
import ImageUpload from '../components/ImageUpload';
import LineButton from '../components/LineButton';
import SectionHeading from '../components/SectionHeading';
import { ROLE_LABELS } from '../labels';
import { useSession } from '../session';
import RefundPending from './RefundPending';

export default function Overview({ onRenamed }: { onRenamed: () => void }) {
  const { me, can } = useSession();
  const [studio, setStudio] = useState<Studio | null>(null);
  const [name, setName] = useState('');
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    api
      .studio()
      .then((t) => {
        setStudio(t);
        setName(t.name);
      })
      .catch(setError);
  }, []);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSaved(false);
    try {
      setStudio(await api.renameStudio(name));
      setSaved(true);
      onRenamed();
    } catch (err) {
      setError(err);
    }
  }

  const rows: [string, string][] = studio
    ? [
        ['名稱', studio.name],
        ['建立時間', new Date(studio.createdAt).toLocaleString('zh-TW')],
        ['我的帳號', me ? `${me.name}（${me.email}）` : '—'],
        ['我的角色', me ? ROLE_LABELS[me.role] : '—'],
      ]
    : [];

  return (
    <>
      <SectionHeading index="STUDIO" title="商家資訊" />
      <ErrorText error={error} />
      <Box component="dl" sx={{ m: 0, borderTop: 1, borderColor: 'sky.line' }}>
        {rows.map(([label, value]) => (
          <Box key={label} sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '160px 1fr' }, py: 2, borderBottom: 1, borderColor: 'sky.line' }}>
            <Typography component="dt" sx={{ color: 'sky.muted', letterSpacing: '.16em', fontSize: 14 }}>
              {label}
            </Typography>
            <Typography component="dd" sx={{ m: 0, wordBreak: 'break-all' }}>
              {value}
            </Typography>
          </Box>
        ))}
      </Box>

      <Box sx={{ mt: 4 }}>
        <Typography sx={{ mb: 1, letterSpacing: '.16em' }}>商家 Logo</Typography>
        <ImageUpload label="Logo" load={api.studioLogo} upload={api.uploadStudioLogo} canUpload={can('studio:update')} onUploaded={() => window.dispatchEvent(new Event('studio-logo-updated'))} />
      </Box>

      {can('studio:update') && studio && (
        <Stack component="form" onSubmit={onSubmit} sx={{ mt: 6, gap: 2, maxWidth: 480 }}>
          <Typography sx={{ letterSpacing: '.16em' }}>修改商家名稱</Typography>
          <TextField label="商家名稱" required value={name} onChange={(e) => setName(e.target.value)} slotProps={{ htmlInput: { maxLength: 100 } }} />
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
            <LineButton type="submit" disabled={!name.trim() || name === studio.name}>
              儲存
            </LineButton>
            {saved && <Typography sx={{ color: 'sky.muted', fontSize: 14 }}>已儲存</Typography>}
          </Box>
        </Stack>
      )}

      {can('booking:read') && <RefundPending />}

      <ChangePassword />
    </>
  );
}

function ChangePassword() {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSaved(false);
    try {
      await api.changePassword(current, next);
      setCurrent('');
      setNext('');
      setSaved(true);
    } catch (err) {
      setError(err);
    }
  }

  return (
    <Stack component="form" onSubmit={onSubmit} sx={{ mt: 6, gap: 2, maxWidth: 480 }}>
      <Typography sx={{ letterSpacing: '.16em' }}>變更我的密碼</Typography>
      <ErrorText error={error} />
      <TextField label="目前密碼" type="password" autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} />
      <TextField label="新密碼（至少 12 個字元）" type="password" autoComplete="new-password" required value={next} onChange={(e) => setNext(e.target.value)} slotProps={{ htmlInput: { minLength: 12, maxLength: 200 } }} />
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
        <LineButton type="submit" disabled={!current || next.length < 12}>
          變更密碼
        </LineButton>
        {saved && <Typography sx={{ color: 'sky.muted', fontSize: 14 }}>已變更</Typography>}
      </Box>
    </Stack>
  );
}
