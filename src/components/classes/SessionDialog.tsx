'use client';

import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import Dialog from '@mui/material/Dialog';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Link from '@mui/material/Link';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useRef, useState, type FormEvent } from 'react';
import { bookingRequest, BookingError, errorMessage, safePaymentUrl, type CreatedBooking } from '@/lib/booking';
import { sessionWhen } from '@/lib/classes';
import type { PublicSession } from '@/server/sessions';
import { MAX_PEOPLE } from '@/shared/classes';
import BookingSummary from '../booking/BookingSummary';
import LineButton from '../LineButton';

type Props = {
  session: PublicSession | undefined;
  /** Preselects this course in an open session (from its own page). */
  courseSlug?: string;
  cancelCutoffMinutes: number;
  line: string;
  onClose: () => void;
  /** Seats may have changed: after a booking, or when someone else took them. */
  onChanged: () => void;
};

const cutoffText = (minutes: number) => (minutes % 1440 === 0 ? `${minutes / 1440} 天` : minutes % 60 === 0 ? `${minutes / 60} 小時` : `${minutes} 分鐘`);
/** The site theme hides nothing behind colour alone: choices are real radio buttons, styled as chips. */
const chip = { position: 'relative', display: 'inline-flex', alignItems: 'center', minHeight: 44, px: '16px', borderRadius: '99px', border: 1, borderColor: 'sky.line', bgcolor: 'sky.paper', fontSize: 15, cursor: 'pointer', '& input': { position: 'absolute', inset: 0, opacity: 0, m: 0, width: '100%', height: '100%', cursor: 'pointer' }, '&:has(input:checked)': { borderColor: 'sky.accent', bgcolor: 'sky.blush', fontWeight: 500 }, '&:has(input:focus-visible)': { outline: '2px solid', outlineColor: 'sky.accent', outlineOffset: 2 } } as const;

/** Booking form of one class session, in a dialog. Mount it with a `key` per session. */
export default function SessionDialog({ session: s, courseSlug, cancelCutoffMinutes, line, onClose, onChanged }: Props) {
  const preset = s?.choices.find((c) => c.works.some((w) => w.slug === courseSlug));
  const [category, setCategory] = useState(preset?.category ?? (s?.choices.length === 1 ? s.choices[0]!.category : ''));
  const [courseId, setCourseId] = useState(preset?.works.find((w) => w.slug === courseSlug)?.id ?? '');
  const [start, setStart] = useState('');
  const [people, setPeople] = useState(1);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [created, setCreated] = useState<CreatedBooking>();
  const [copied, setCopied] = useState(false);
  const lock = useRef(false);
  if (!s) return null;

  const choice = s.choices.find((c) => c.category === category);
  const work = choice?.works.find((w) => w.id === (courseId || (choice.works.length === 1 ? choice.works[0]!.id : '')));
  const slot = s.slots.find((x) => x.start === start);
  const left = s.kind === 'open' ? slot?.left ?? s.left : s.left;
  const limit = Math.min(MAX_PEOPLE, Math.max(1, left));
  const price = s.kind === 'open' ? work?.priceLabel ?? (choice ? '依作品而定' : '依選擇的作品而定') : s.priceLabel;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current || !s) return;
    const form = new FormData(event.currentTarget);
    const get = (key: string) => String(form.get(key) ?? '').trim();
    if (!get('name')) { setMessage('請填寫姓名。'); return; }
    lock.current = true; setBusy(true); setMessage('');
    try {
      const result = await bookingRequest<CreatedBooking>('sessions/book', {
        body: {
          sessionId: s.id, people, ...(s.kind === 'open' ? { start, category, ...(work && { courseId: work.id }) } : {}),
          customer: { name: get('name'), email: get('email'), ...(get('phone') ? { phone: get('phone') } : {}) }, lineName: get('lineName'), note: get('note'),
        },
        credentials: 'same-origin',
      });
      if (result.payment) {
        const target = safePaymentUrl(result.payment.paymentUrl, window.location.href);
        if (!target) { setMessage('付款頁面網址異常，預約未完成。請聯絡工作室。'); return; }
        window.location.assign(target);
        return;
      }
      setCreated(result);
      onChanged();
    } catch (error) {
      setMessage(errorMessage(error, 'book'));
      if (error instanceof BookingError && error.status === 409) { setPeople(1); onChanged(); }
    } finally { lock.current = false; setBusy(false); }
  }

  async function copy() {
    if (!created?.manageToken) return;
    try { await navigator.clipboard.writeText(created.manageToken); setCopied(true); } catch { setMessage('無法自動複製，請手動選取管理碼。'); }
  }

  const field = { fullWidth: true, disabled: busy } as const;
  return (
    <Dialog open onClose={() => { if (!busy) onClose(); }} fullWidth maxWidth="sm" aria-labelledby="session-title" slotProps={{ paper: { sx: { bgcolor: 'sky.bg', m: { xs: 1.5, sm: 4 }, width: { xs: 'calc(100% - 24px)', sm: undefined } } } }}>
      <DialogTitle id="session-title" sx={{ pr: 8, fontWeight: 600, lineHeight: 1.5 }}>{created ? (created.booking.status === 'pending' ? '預約已送出' : '預約成功') : s.name}</DialogTitle>
      <ButtonBase aria-label="關閉" onClick={onClose} disabled={busy} sx={{ position: 'absolute', right: 10, top: 10, width: 44, height: 44, borderRadius: '50%', fontSize: 24 }}>×</ButtonBase>
      <DialogContent>
        {created ? (
          <Stack spacing={2.5} role="status">
            <Alert severity="success">{created.booking.status === 'pending' ? '工作室確認後會再通知您。' : '座位已為您保留，期待見面。'}</Alert>
            <BookingSummary booking={created.booking} />
            <TextField label="預約管理碼" value={created.manageToken ?? ''} slotProps={{ input: { readOnly: true } }} />
            <LineButton onClick={() => void copy()}>{copied ? '已複製管理碼' : '複製管理碼'}</LineButton>
            <Typography>{created.manageTokenEmailed ? '管理碼也已寄到您的信箱（請留意垃圾郵件匣）。' : '請先複製保存，離開此頁後不會保留。'}之後可憑管理碼<Link href="/booking/manage" sx={{ textDecoration: 'underline' }}>查詢或取消預約</Link>。</Typography>
            {message && <Alert severity="warning">{message}</Alert>}
            <LineButton solid external href={line}>加入 LINE 官方帳號</LineButton>
          </Stack>
        ) : (
          <Stack spacing={2.5}>
            <Box component="dl" sx={{ m: 0, display: 'grid', gridTemplateColumns: '56px minmax(0,1fr)', gap: '6px 12px', '& dt': { color: 'sky.muted' }, '& dd': { m: 0 } }}>
              <dt>時間</dt><dd>{sessionWhen(s)}</dd>
              <dt>費用</dt><dd>{price}</dd>
              <dt>名額</dt><dd>{s.state === 'full' ? '已額滿' : `剩 ${left} 位`}</dd>
            </Box>
            {s.courseSlug && s.courseSlug !== courseSlug && <Link href={`/courses/${s.courseSlug}`} sx={{ textDecoration: 'underline', alignSelf: 'flex-start' }}>看課程介紹</Link>}

            {s.state !== 'open' ? <>
              {message && <Alert severity="warning">{message}</Alert>}
              <Alert severity="info">{s.state === 'full' ? '這個場次已額滿。想候補或詢問能否加位，請用 LINE 告訴我們。' : '這個場次已停止線上預約，想參加請用 LINE 詢問。'}</Alert>
              <LineButton solid external href={line}>用 LINE 詢問</LineButton>
            </> : (
              <Stack component="form" spacing={2.5} onSubmit={submit}>
                {s.kind === 'open' && <>
                  <TextField {...field} select required label="時段（每次 1.5 小時）" value={start} onChange={(e) => { setStart(e.target.value); setPeople(1); }}>
                    {s.slots.map((x) => <MenuItem key={x.start} value={x.start} disabled={x.left <= 0}>{x.label}（{x.left > 0 ? `剩 ${x.left} 位` : '已額滿'}）</MenuItem>)}
                  </TextField>
                  <Box component="fieldset" sx={{ border: 0, m: 0, p: 0 }}>
                    <Box component="legend" sx={{ p: 0, mb: 1, fontWeight: 500 }}>想做什麼</Box>
                    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>{s.choices.map((c) => <Box component="label" key={c.category} sx={chip}><input type="radio" name="category" required disabled={busy} checked={category === c.category} onChange={() => { setCategory(c.category); setCourseId(''); }} />{c.category}</Box>)}</Box>
                  </Box>
                  {choice && choice.works.length > 0 && <Box component="fieldset" sx={{ border: 0, m: 0, p: 0 }}>
                    <Box component="legend" sx={{ p: 0, mb: 1, fontWeight: 500 }}>作品</Box>
                    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>{choice.works.map((w) => <Box component="label" key={w.id} sx={chip}><input type="radio" name="work" required disabled={busy} checked={work?.id === w.id} onChange={() => setCourseId(w.id)} />{w.name}</Box>)}</Box>
                  </Box>}
                </>}
                <TextField {...field} select label="人數" value={Math.min(people, limit)} onChange={(e) => setPeople(Number(e.target.value))}>
                  {Array.from({ length: limit }, (_, i) => <MenuItem key={i} value={i + 1}>{i + 1} 人</MenuItem>)}
                </TextField>
                <TextField {...field} required label="姓名" name="name" autoComplete="name" slotProps={{ htmlInput: { maxLength: 100 } }} />
                <TextField {...field} required label="Email" name="email" type="email" autoComplete="email" helperText="確認信與管理碼會寄到這裡" slotProps={{ htmlInput: { maxLength: 254 } }} />
                <TextField {...field} label="電話（選填）" name="phone" type="tel" autoComplete="tel" slotProps={{ htmlInput: { maxLength: 30 } }} />
                <TextField {...field} label="LINE 暱稱（選填）" name="lineName" autoComplete="nickname" slotProps={{ htmlInput: { maxLength: 40 } }} />
                <TextField {...field} label="想說的話（選填）" name="note" multiline minRows={2} slotProps={{ htmlInput: { maxLength: 900 } }} />
                {message && <Alert severity="warning">{message}</Alert>}
                <LineButton solid type="submit" disabled={busy || (s.kind === 'open' && !start)}>{busy ? '正在送出…' : '送出預約'}</LineButton>
                <Typography variant="body2" sx={{ color: 'sky.muted' }}>開始前 {cutoffText(cancelCutoffMinutes)}可線上取消。送出即表示同意<Link href="/privacy" sx={{ textDecoration: 'underline' }}>隱私權政策</Link>。</Typography>
              </Stack>
            )}
          </Stack>
        )}
      </DialogContent>
    </Dialog>
  );
}
