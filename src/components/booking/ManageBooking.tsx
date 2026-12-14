'use client';

import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { type FormEvent, useRef, useState } from 'react';
import { bookingRequest, BookingError, errorMessage, type Booking, type RecoveryChallenge, type RecoveryResult } from '@/lib/booking';
import LineButton from '../LineButton';
import BookingSummary from './BookingSummary';

type Mode = 'code' | 'recovery';

export default function ManageBooking() {
  const [mode, setMode] = useState<Mode>('code');
  const [token, setToken] = useState('');
  const [booking, setBooking] = useState<Booking>();
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [message, setMessage] = useState('');
  const [cancelTarget, setCancelTarget] = useState<Booking>();
  const [reason, setReason] = useState('');
  const [challenge, setChallenge] = useState<RecoveryChallenge>();
  const [challengeId, setChallengeId] = useState('');
  const [code, setCode] = useState('');
  const [sessionToken, setSessionToken] = useState('');
  const [recovered, setRecovered] = useState<Booking[]>([]);

  async function manage() {
    if (lock.current) return;
    if (!/^[A-Za-z0-9_-]{43}$/.test(token.trim())) { setMessage('請輸入完整的 43 字元管理碼。'); return; }
    lock.current = true; setBusy(true); setMessage(''); setBooking(undefined);
    try { setBooking(await bookingRequest<Booking>('manage', { body: { token: token.trim() } })); }
    catch (error) { setMessage(errorMessage(error, 'manage')); }
    finally { lock.current = false; setBusy(false); }
  }

  async function requestRecovery(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current) return;
    const form = new FormData(event.currentTarget);
    lock.current = true; setBusy(true); setMessage(''); setRecovered([]); setSessionToken('');
    try {
      const next = await bookingRequest<RecoveryChallenge>('recovery/request', { body: {
        name: String(form.get('name') ?? '').trim(), contactType: String(form.get('contactType')), contact: String(form.get('contact') ?? '').trim(),
      } });
      setChallenge(next); setChallengeId(next.challengeId);
      setMessage('若資料吻合，驗證碼已寄至預約使用的 Email。請檢查收件匣與垃圾郵件。');
    } catch (error) { setMessage(errorMessage(error, 'manage')); }
    finally { lock.current = false; setBusy(false); }
  }

  async function verifyRecovery(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current) return;
    lock.current = true; setBusy(true); setMessage('');
    try {
      const result = await bookingRequest<RecoveryResult>('recovery/verify', { body: { challengeId, code: code.trim() } });
      setSessionToken(result.sessionToken); setRecovered(result.bookings); setMessage(result.bookings.length ? '身分驗證成功。' : '身分驗證成功，目前沒有可管理的預約。');
    } catch (error) { setMessage(errorMessage(error, 'manage')); }
    finally { lock.current = false; setBusy(false); }
  }

  async function cancelBooking() {
    if (!cancelTarget || lock.current) return;
    lock.current = true; setBusy(true); setMessage('');
    try {
      if (mode === 'recovery') {
        const updated = await bookingRequest<Booking>('recovery/cancel', { body: { sessionToken, bookingId: cancelTarget.id, reason: reason.trim() } });
        setRecovered((items) => items.map((item) => item.id === updated.id ? updated : item));
      } else {
        setBooking(await bookingRequest<Booking>('manage/cancel', { body: { token: token.trim(), reason: reason.trim() } }));
      }
      setMessage('預約已取消。');
    } catch (error) {
      setMessage(errorMessage(error, 'manage'));
      if (mode === 'code') setBooking(undefined);
      if (mode === 'recovery' && error instanceof BookingError && error.code === 'RECOVERY_SESSION_INVALID') {
        setSessionToken(''); setRecovered([]); setChallenge(undefined); setChallengeId(''); setCode('');
      }
    }
    finally { lock.current = false; setBusy(false); setCancelTarget(undefined); setReason(''); }
  }

  function switchMode(next: Mode) {
    setMode(next); setMessage(''); setCancelTarget(undefined); setReason('');
    if (next === 'code') {
      setChallenge(undefined); setChallengeId(''); setCode(''); setSessionToken(''); setRecovered([]);
    }
  }

  return <Stack spacing={4}>
    <Box role="group" aria-label="預約查詢方式" sx={{ display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: 2 }}>
      <LineButton aria-pressed={mode === 'code'} onClick={() => switchMode('code')} sx={mode === 'code' ? { bgcolor: 'sky.ink', color: 'sky.bg' } : undefined}>使用管理碼</LineButton>
      <LineButton aria-pressed={mode === 'recovery'} onClick={() => switchMode('recovery')} sx={mode === 'recovery' ? { bgcolor: 'sky.ink', color: 'sky.bg' } : undefined}>找不到管理碼</LineButton>
    </Box>

    {mode === 'code' ? <>
      <Box component="form" onSubmit={(event: FormEvent) => { event.preventDefault(); void manage(); }} sx={{ display: 'grid', gap: 3 }}>
        <TextField label="預約管理碼" required value={token} disabled={busy} onChange={(event) => { setToken(event.target.value); setBooking(undefined); setMessage(''); setReason(''); }} autoComplete="off" slotProps={{ htmlInput: { maxLength: 43, spellCheck: false, autoCapitalize: 'none' } }} helperText="請貼上預約成功時提供的管理碼。預約結束後管理碼即失效。" />
        <LineButton type="submit" disabled={busy}>{busy ? '處理中…' : '查詢預約'}</LineButton>
      </Box>
      {booking && <><BookingSummary booking={booking} />{booking.cancellable ? <LineButton onClick={() => setCancelTarget(booking)} disabled={busy}>取消預約</LineButton> : <Alert severity="info">這筆預約目前無法線上取消。如需協助，請聯絡工作室。</Alert>}</>}
    </> : <>
      {!challenge && <Box component="form" onSubmit={requestRecovery} sx={{ display: 'grid', gap: 3 }}>
        <Typography>輸入預約姓名及 Email 或電話。為保護個人資料，系統只會把驗證碼寄到預約保存的 Email。</Typography>
        <TextField label="預約姓名" name="name" required disabled={busy} autoComplete="name" slotProps={{ htmlInput: { maxLength: 100 } }} />
        <TextField select label="核對方式" name="contactType" defaultValue="email" disabled={busy} slotProps={{ select: { native: true } }}><option value="email">Email</option><option value="phone">電話</option></TextField>
        <TextField label="Email 或電話" name="contact" required disabled={busy} autoComplete="off" slotProps={{ htmlInput: { maxLength: 254 } }} />
        <LineButton type="submit" disabled={busy}>{busy ? '申請中…' : '寄送驗證碼'}</LineButton>
      </Box>}
      {challenge && !sessionToken && <Box component="form" onSubmit={verifyRecovery} sx={{ display: 'grid', gap: 3 }}>
        <TextField label="六位數驗證碼" required value={code} disabled={busy} onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} autoComplete="one-time-code" slotProps={{ htmlInput: { inputMode: 'numeric', pattern: '[0-9]{6}' } }} />
        <LineButton type="submit" disabled={busy || code.length !== 6}>{busy ? '驗證中…' : '驗證並查詢'}</LineButton>
        <LineButton onClick={() => { setChallenge(undefined); setChallengeId(''); setCode(''); setMessage(''); }}>重新輸入資料</LineButton>
      </Box>}
      {sessionToken && <Stack spacing={3}>{recovered.map((item) => <Stack key={item.id} spacing={2}><BookingSummary booking={item} />{item.cancellable && <LineButton onClick={() => setCancelTarget(item)} disabled={busy}>取消這筆預約</LineButton>}</Stack>)}</Stack>}
    </>}

    {message && <Alert severity={message.includes('成功') || message.includes('已取消') ? 'success' : 'info'} role="status">{message}</Alert>}
    <Dialog open={!!cancelTarget} onClose={() => { if (!busy) setCancelTarget(undefined); }} aria-labelledby="cancel-title" fullWidth maxWidth="sm">
      <DialogTitle id="cancel-title">確定要取消預約？</DialogTitle>
      <DialogContent>{cancelTarget?.paymentStatus === 'paid' && <Alert severity="info" sx={{ mb: 2 }}>這筆預約已以 LINE Pay 付款。取消後，退款由工作室確認後原路退回，詳見<a href="/refund-policy">退款政策</a>。</Alert>}<TextField label="取消原因（選填）" fullWidth multiline value={reason} disabled={busy} onChange={(event) => setReason(event.target.value)} slotProps={{ htmlInput: { maxLength: 500 } }} sx={{ mt: 1 }} /></DialogContent>
      <DialogActions><LineButton disabled={busy} onClick={() => setCancelTarget(undefined)}>保留預約</LineButton><LineButton disabled={busy} onClick={() => void cancelBooking()}>{busy ? '取消中…' : '確定取消'}</LineButton></DialogActions>
    </Dialog>
  </Stack>;
}
