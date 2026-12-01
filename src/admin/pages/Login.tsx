import Alert from '@mui/material/Alert';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState, type FormEvent } from 'react';
import { api, ApiError } from '../api';
import AuthCard from '../components/AuthCard';
import ErrorText from '../components/ErrorText';
import LineButton from '../components/LineButton';
import { useSession } from '../session';

type Mode = 'login' | 'forgot' | 'sent';

export default function Login() {
  const { login } = useSession();
  const [mode, setMode] = useState<Mode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void run(async () => {
      try {
        await login(email, password);
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) throw new Error('Email 或密碼不正確');
        if (err instanceof ApiError && err.status === 429) throw new Error('登入失敗次數過多，請 15 分鐘後再試');
        throw err;
      }
    });
  }

  function onForgot(e: FormEvent) {
    e.preventDefault();
    void run(async () => {
      try {
        await api.forgotPassword(email);
        setMode('sent');
      } catch (err) {
        throw err instanceof ApiError && err.status === 429 ? new Error('申請次數過多，請稍後再試') : err;
      }
    });
  }

  function switchMode(next: Mode) {
    setError(null);
    setMode(next);
  }

  return (
    <AuthCard>
      <ErrorText error={error} />

      {mode === 'sent' ? (
        <Stack sx={{ gap: 3 }}>
          <Alert severity="success" variant="outlined">
            如果 {email} 有帳號，我們已寄出重設密碼的連結，請在 30 分鐘內開啟。沒收到的話，請檢查垃圾郵件匣。
          </Alert>
          <LineButton onClick={() => switchMode('login')}>回到登入</LineButton>
        </Stack>
      ) : mode === 'forgot' ? (
        <Stack component="form" onSubmit={onForgot} sx={{ gap: 2.5 }}>
          <Typography sx={{ textAlign: 'center', letterSpacing: '.16em' }}>忘記密碼</Typography>
          <Typography sx={{ fontSize: 14, color: 'sky.muted' }}>輸入帳號的 Email，我們會寄送重設密碼的連結。</Typography>
          <TextField label="Email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
          <LineButton type="submit" disabled={busy}>
            寄送重設連結
          </LineButton>
          <Link component="button" type="button" onClick={() => switchMode('login')} sx={{ fontSize: 13, color: 'sky.muted' }}>
            回到登入
          </Link>
        </Stack>
      ) : (
        <Stack component="form" onSubmit={onSubmit} sx={{ gap: 2.5 }}>
          <TextField label="Email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
          <TextField
            label="密碼"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <LineButton type="submit" disabled={busy}>
            登入
          </LineButton>
          <Link component="button" type="button" onClick={() => switchMode('forgot')} sx={{ fontSize: 13, color: 'sky.muted' }}>
            忘記密碼？
          </Link>
        </Stack>
      )}
    </AuthCard>
  );
}
