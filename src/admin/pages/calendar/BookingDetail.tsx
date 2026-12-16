import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Drawer from '@mui/material/Drawer';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { formatMoney } from '@/shared';
import { useCallback, useEffect, useState } from 'react';
import { api, type BookingDetail as Detail, type BookingEvent, type BookingStatus, type Member, type Staff } from '../../api';
import { useConfirm } from '../../components/ConfirmDialog';
import ErrorText from '../../components/ErrorText';
import LineButton from '../../components/LineButton';
import { BOOKING_STATUS_LABELS } from '../../labels';
import { STATUS_STYLE } from './CalendarGrid';
import PaymentPanel from './PaymentPanel';

/** The status changes the API allows from each status (bookings.service.ts TRANSITIONS). */
type Target = Exclude<BookingStatus, 'pending' | 'awaiting_payment'>;
const NEXT: Record<BookingStatus, { to: Target; label: string; danger?: boolean }[]> = {
  // Confirmed by LINE Pay once paid; the studio may only release the hold.
  awaiting_payment: [{ to: 'cancelled', label: '取消預約', danger: true }],
  pending: [
    { to: 'confirmed', label: '確認' },
    { to: 'cancelled', label: '取消預約', danger: true },
  ],
  confirmed: [
    { to: 'completed', label: '完成' },
    { to: 'no_show', label: '未到', danger: true },
    { to: 'cancelled', label: '取消預約', danger: true },
  ],
  completed: [{ to: 'no_show', label: '改為未到' }],
  no_show: [{ to: 'completed', label: '改為完成' }],
  cancelled: [],
};

const show = (local: string) => local.replace('T', ' ');

type Props = { id: string; staff: Staff[]; members: Member[]; editable: boolean; onClose: () => void; onChanged: () => void };

/** One booking: details, history, status changes, reschedule and note. */
export default function BookingDetail({ id, staff, members, editable, onClose, onChanged }: Props) {
  const [booking, setBooking] = useState<Detail | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [moving, setMoving] = useState<{ start: string; staffId: string } | null>(null);
  const [note, setNote] = useState('');
  const [confirm, confirmDialog] = useConfirm();

  const load = useCallback(
    () =>
      api
        .booking(id)
        .then((b) => {
          setBooking(b);
          setNote(b.note);
        })
        .catch(setError),
    [id],
  );
  useEffect(() => void load(), [load]);

  async function act(action: () => Promise<Detail>) {
    setError(null);
    try {
      const updated = await action();
      setBooking(updated);
      setNote(updated.note);
      setMoving(null);
      onChanged();
    } catch (err) {
      setError(err);
    }
  }

  async function changeStatus(to: Target, label: string, danger?: boolean) {
    const paid = to === 'cancelled' && booking?.payment?.status === 'paid';
    if (danger && !(await confirm({ title: `確定要${label}？`, message: paid ? '這筆預約已以 LINE Pay 付款；取消後請在下方付款區塊處理退款。' : undefined, confirmLabel: label, danger: true }))) return;
    await act(() => api.changeBookingStatus(id, to));
  }

  const staffName = (sid: string | null) => staff.find((s) => s.id === sid)?.displayName ?? '—';
  const actor = (e: BookingEvent) => (e.actorUserId ? (members.find((m) => m.userId === e.actorUserId)?.name ?? '成員') : '顧客（線上）');
  const active = booking && (booking.status === 'pending' || booking.status === 'confirmed');
  const updated = (b: Detail) => {
    setBooking(b);
    onChanged();
  };

  return (
    <Drawer anchor="right" open onClose={onClose} slotProps={{ paper: { sx: { width: { xs: '100%', sm: 420 }, bgcolor: 'sky.bg', p: 3 } } }}>
      <Box sx={{ display: 'flex', justifyContent: 'flex-end', mb: 1 }}>
        <Button onClick={onClose} aria-label="關閉詳情">關閉</Button>
      </Box>
      <ErrorText error={error} />
      {booking && (
        <Stack sx={{ gap: 3 }}>
          <Box>
            <Box
              component="span"
              sx={{ fontSize: 12, px: 1, py: 0.25, borderRadius: 1, bgcolor: STATUS_STYLE[booking.status].bg, color: STATUS_STYLE[booking.status].text }}
            >
              {BOOKING_STATUS_LABELS[booking.status]}
            </Box>
            <Typography sx={{ mt: 1, fontSize: 20, letterSpacing: '.12em' }}>{booking.serviceName}</Typography>
            <Typography sx={{ color: 'sky.muted' }}>
              {show(booking.startLocal)}{booking.sessionKind !== 'fixed' && `–${booking.endLocal.slice(11)}`}・{booking.sessionId ? `${booking.people} 人` : staffName(booking.staffId)}
            </Typography>
          </Box>

          <Box component="dl" sx={{ m: 0, display: 'grid', gridTemplateColumns: '72px 1fr', rowGap: 1, fontSize: 14, '& dt': { color: 'sky.muted' }, '& dd': { m: 0 } }}>
            <dt>顧客</dt>
            <dd>{booking.customer.name}</dd>
            <dt>電話</dt>
            <dd>{booking.customer.phone ?? '—'}</dd>
            <dt>Email</dt>
            <dd style={{ wordBreak: 'break-all' }}>{booking.customer.email ?? '—'}</dd>
            {booking.lineName && <><dt>LINE</dt><dd>{booking.lineName}</dd></>}
            <dt>金額</dt>
            <dd>{booking.sessionId ? `${booking.priceText}${booking.priceAmount > 0 ? `，共 ${formatMoney(booking.priceAmount, booking.currency)}` : ''}` : formatMoney(booking.priceAmount, booking.currency)}</dd>
            <dt>來源</dt>
            <dd>{booking.source === 'public' ? '線上預約' : '後台'}</dd>
          </Box>

          {booking.payment && <PaymentPanel booking={booking} members={members} onUpdated={updated} />}

          {editable && NEXT[booking.status].length > 0 && (
            <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
              {NEXT[booking.status].map((n) => (
                <Button key={n.to} variant={n.danger ? 'outlined' : 'contained'} color={n.danger ? 'error' : 'primary'} size="small" onClick={() => void changeStatus(n.to, n.label, n.danger)}>
                  {n.label}
                </Button>
              ))}
              {active && booking.staffId && (
                <Button size="small" onClick={() => setMoving({ start: booking.startLocal, staffId: booking.staffId! })}>
                  改期
                </Button>
              )}
            </Box>
          )}

          {moving && (
            <Stack sx={{ gap: 2, p: 2, border: 1, borderColor: 'sky.line', bgcolor: 'sky.paper' }}>
              <TextField
                label="新的開始時間"
                type="datetime-local"
                value={moving.start}
                onChange={(e) => setMoving({ ...moving, start: e.target.value })}
                slotProps={{ inputLabel: { shrink: true }, htmlInput: { step: 300 } }}
              />
              <TextField select label="員工" value={moving.staffId} onChange={(e) => setMoving({ ...moving, staffId: e.target.value })}>
                {staff
                  .filter((s) => (booking.serviceId !== null && s.serviceIds.includes(booking.serviceId)) || s.id === booking.staffId)
                  .map((s) => (
                    <MenuItem key={s.id} value={s.id}>
                      {s.displayName}
                    </MenuItem>
                  ))}
              </TextField>
              <Box sx={{ display: 'flex', gap: 1, justifyContent: 'flex-end' }}>
                <Button onClick={() => setMoving(null)}>取消</Button>
                <LineButton onClick={() => void act(() => api.rescheduleBooking(id, moving))}>確定改期</LineButton>
              </Box>
            </Stack>
          )}

          <Stack sx={{ gap: 1 }}>
            <TextField label="備註" multiline minRows={2} value={note} disabled={!editable} onChange={(e) => setNote(e.target.value)} slotProps={{ htmlInput: { maxLength: 1000 } }} />
            {editable && note !== booking.note && (
              <Box sx={{ alignSelf: 'flex-end' }}>
                <LineButton onClick={() => void act(() => api.updateBookingNote(id, note))}>儲存備註</LineButton>
              </Box>
            )}
          </Stack>

          <Box>
            <Typography sx={{ letterSpacing: '.16em', mb: 1 }}>歷程</Typography>
            {booking.events.map((e, i) => (
              <Box key={i} sx={{ fontSize: 13, py: 0.75, borderTop: 1, borderColor: 'sky.line' }}>
                <Box sx={{ color: 'sky.muted' }}>
                  {new Date(e.createdAt).toLocaleString('zh-TW')}・{actor(e)}
                </Box>
                {e.type === 'created' && `建立（${BOOKING_STATUS_LABELS[e.toStatus!]}）`}
                {e.type === 'status_changed' && `${BOOKING_STATUS_LABELS[e.fromStatus!]} → ${BOOKING_STATUS_LABELS[e.toStatus!]}`}
                {e.type === 'rescheduled' &&
                  `改期：${show(e.fromStartLocal!)} → ${show(e.toStartLocal!)}${e.fromStaffId !== e.toStaffId ? `（${staffName(e.fromStaffId)} → ${staffName(e.toStaffId)}）` : ''}`}
                {e.reason && <Box sx={{ color: 'sky.muted' }}>原因：{e.reason}</Box>}
              </Box>
            ))}
          </Box>
        </Stack>
      )}
      {confirmDialog}
    </Drawer>
  );
}
