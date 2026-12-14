'use client';

import Alert from '@mui/material/Alert';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useEffect, useState } from 'react';
import { bookingRequest, errorMessage, type PaymentResult as Result } from '@/lib/booking';
import LineButton from '../LineButton';
import BookingSummary from './BookingSummary';

/** Checks while LINE Pay's answer is still being reconciled. */
const POLLS = 6;
const POLL_MS = 4_000;

const MESSAGES: Record<Exclude<Result['state'], 'paid'>, { severity: 'info' | 'warning'; text: string }> = {
  processing: { severity: 'info', text: '正在向 LINE Pay 確認付款結果，請稍候，請勿重複付款。' },
  waiting: { severity: 'warning', text: '尚未完成付款。若已離開 LINE Pay 付款頁，這筆預約會在保留時間結束後自動取消，請重新預約。' },
  cancelled: { severity: 'warning', text: '付款已取消，預約未成立，時段已釋出。歡迎重新預約。' },
  expired: { severity: 'warning', text: '付款保留時間已過，預約未成立，也沒有扣款。歡迎重新預約。' },
  failed: { severity: 'warning', text: '付款未完成，預約未成立，也沒有扣款。請重新預約或改用其他方式聯絡工作室。' },
};

export default function PaymentResult({ orderId }: { orderId?: string }) {
  const [result, setResult] = useState<Result>();
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!orderId) return;
    const controller = new AbortController();
    let polls = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = () => bookingRequest<Result>('payment/result', { body: { orderId }, signal: controller.signal, credentials: 'same-origin' })
      .then((next) => {
        if (controller.signal.aborted) return;
        setResult(next);
        if (next.state === 'processing' && ++polls < POLLS) timer = setTimeout(load, POLL_MS);
      })
      .catch((err) => { if (!controller.signal.aborted) setError(errorMessage(err, 'manage')); });
    void load();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [orderId]);

  async function copy() {
    if (!result?.manageToken) return;
    try { await navigator.clipboard.writeText(result.manageToken); setCopied(true); }
    catch { setError('無法自動複製，請手動選取管理碼。'); }
  }

  if (!orderId) return <Alert severity="warning">找不到付款資料。請到「管理預約」查詢，或重新預約。</Alert>;
  if (error && !result) return <Stack spacing={2}><Alert severity="warning">{error}</Alert><LineButton href="/booking/manage">查詢預約</LineButton></Stack>;
  if (!result) return <Typography role="status">正在確認付款結果…</Typography>;

  if (result.state !== 'paid') {
    const { severity, text } = MESSAGES[result.state];
    return <Stack spacing={3} role="status">
      <Alert severity={severity}>{text}</Alert>
      {result.state === 'processing' && <Typography>若一段時間後仍未更新，請稍後到「管理預約」查詢，或聯絡工作室。</Typography>}
      <LineButton href="/booking">{result.state === 'processing' ? '回到預約頁' : '重新預約'}</LineButton>
    </Stack>;
  }

  return <Stack spacing={3} role="status">
    <Alert severity="success">付款完成，預約成功。</Alert>
    {result.booking && <BookingSummary booking={result.booking} />}
    {result.manageToken ? <>
      <TextField label="預約管理碼" value={result.manageToken} slotProps={{ input: { readOnly: true } }} />
      <LineButton onClick={() => void copy()}>{copied ? '已複製管理碼' : '複製管理碼'}</LineButton>
      {result.manageTokenEmailed && <Alert severity="info">管理碼也已寄到您填寫的信箱，請留意收信（也可能在垃圾郵件匣）。</Alert>}
      <Typography>請複製並妥善保存管理碼。憑此碼可查詢及取消預約，請勿公開分享。</Typography>
    </> : <Typography>預約確認信與管理碼已寄到預約時填寫的 Email。若沒有收到，可在「管理預約」以姓名與 Email 驗證後查詢。</Typography>}
    {error && <Alert severity="warning">{error}</Alert>}
    <LineButton href="/booking/manage">查詢或取消預約</LineButton>
  </Stack>;
}
