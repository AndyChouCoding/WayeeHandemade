import Alert from '@mui/material/Alert';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState, type FormEvent } from 'react';
import { api, ApiError } from '../api';
import AuthCard from '../components/AuthCard';
import ErrorText from '../components/ErrorText';
import LineButton from '../components/LineButton';

const MIN_LENGTH = 12;

/** Reads the token once and drops it from the address bar, so it stays out of the history. */
function takeToken(): string | null {
  const token = new URLSearchParams(window.location.hash.slice(1)).get('token');
  if (window.location.hash) history.replaceState(null, '', window.location.pathname);
  return token;
}

export default function ResetPassword({ onDone }: { onDone: () => void }) {
  const [token] = useState(takeToken);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [done, setDone] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (password !== confirm) return setError(new Error('兩次輸入的密碼不一致'));
    setBusy(true);
    setError(null);
    try {
      await api.resetPassword(token!, password);
      setDone(true);
    } catch (err) {
      setError(err instanceof ApiError && err.status === 400 ? new Error('連結無效或已過期，請重新申請重設密碼') : err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthCard>
      {done ? (
        <Stack sx={{ gap: 3 }}>
          <Alert severity="success" variant="outlined">
            密碼已更新。所有裝置都已登出，請用新密碼登入。
          </Alert>
          <LineButton onClick={onDone}>前往登入</LineButton>
        </Stack>
      ) : !token ? (
        <Stack sx={{ gap: 3 }}>
          <Alert severity="error" variant="outlined">
            連結不完整，請從信件中重新開啟，或重新申請重設密碼。
          </Alert>
          <LineButton onClick={onDone}>回到登入</LineButton>
        </Stack>
      ) : (
        <Stack component="form" onSubmit={(e) => void onSubmit(e)} sx={{ gap: 2.5 }}>
          <Typography sx={{ textAlign: 'center', letterSpacing: '.16em' }}>設定新密碼</Typography>
          <ErrorText error={error} />
          <TextField
            label="新密碼"
            type="password"
            autoComplete="new-password"
            required
            slotProps={{ htmlInput: { minLength: MIN_LENGTH, maxLength: 200 } }}
            helperText={`至少 ${MIN_LENGTH} 個字元`}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <TextField
            label="再輸入一次"
            type="password"
            autoComplete="new-password"
            required
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
          />
          <LineButton type="submit" disabled={busy}>
            更新密碼
          </LineButton>
        </Stack>
      )}
    </AuthCard>
  );
}
