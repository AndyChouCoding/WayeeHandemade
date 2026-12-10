import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { formatMoney } from '@/shared';
import { useState } from 'react';
import { api, type BookingDetail, type Member } from '../../api';
import { useConfirm } from '../../components/ConfirmDialog';
import ErrorText from '../../components/ErrorText';
import { PAYMENT_STATUS_LABELS } from '../../labels';
import { useSession } from '../../session';

type Props = { booking: BookingDetail; members: Member[]; onUpdated: (b: BookingDetail) => void };

/** A booking's LINE Pay payment: state, refunds, and (payment:refund) refund or close. */
export default function PaymentPanel({ booking, members, onUpdated }: Props) {
  const { can } = useSession();
  const payment = booking.payment!;
  const [amount, setAmount] = useState(String(payment.refundableAmount));
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [confirm, confirmDialog] = useConfirm();
  const money = (value: number) => formatMoney(value, payment.currency);
  const actor = (id: string | null) => (id ? (members.find((m) => m.userId === id)?.name ?? '成員') : '系統');
  const value = Number(amount);
  const valid = Number.isInteger(value) && value >= 1 && value <= payment.refundableAmount;
  const refundStatus = payment.refundedAmount === 0 ? '' : payment.refundedAmount >= payment.amount ? '（已全額退款）' : `（已退 ${money(payment.refundedAmount)}）`;

  async function run(action: () => Promise<BookingDetail>) {
    setBusy(true);
    setError(null);
    try {
      const updated = await action();
      onUpdated(updated);
      setAmount(String(updated.payment?.refundableAmount ?? 0));
      setReason('');
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  async function refund() {
    if (!valid || !(await confirm({ title: `確定透過 LINE Pay 退款 ${money(value)}？`, message: '退款送出後無法撤回。', confirmLabel: '退款', danger: true }))) return;
    await run(() => api.refundBooking(booking.id, value, reason.trim() || undefined));
  }

  async function close() {
    if (!(await confirm({ title: '確定不再退款？', message: `剩餘 ${money(payment.refundableAmount)} 將不會退還，這筆預約會從待退款清單移除。`, confirmLabel: '不再退款', danger: true }))) return;
    await run(() => api.closeRefund(booking.id, reason.trim() || undefined));
  }

  return (
    <Stack sx={{ gap: 1.5, p: 2, border: 1, borderColor: 'sky.line', bgcolor: 'sky.paper' }} aria-label="線上付款">
      <Typography sx={{ letterSpacing: '.16em' }}>LINE Pay 付款</Typography>
      <Box component="dl" sx={{ m: 0, display: 'grid', gridTemplateColumns: '72px 1fr', rowGap: 0.5, fontSize: 14, '& dt': { color: 'sky.muted' }, '& dd': { m: 0, wordBreak: 'break-all' } }}>
        <dt>狀態</dt>
        <dd>{PAYMENT_STATUS_LABELS[payment.status]}{refundStatus}</dd>
        <dt>金額</dt>
        <dd>{money(payment.amount)}</dd>
        {payment.paidAt && <><dt>付款時間</dt><dd>{new Date(payment.paidAt).toLocaleString('zh-TW')}</dd></>}
        <dt>訂單編號</dt>
        <dd>{payment.orderId}</dd>
        {payment.transactionId && <><dt>交易編號</dt><dd>{payment.transactionId}</dd></>}
        {payment.failureCode && <><dt>代碼</dt><dd>{payment.failureCode}</dd></>}
      </Box>
      {payment.refunds.map((r, i) => (
        <Typography key={i} sx={{ fontSize: 13, color: 'sky.muted' }}>
          {new Date(r.createdAt).toLocaleString('zh-TW')}・{actor(r.actorUserId)} 退款 {money(r.amount)}{r.reason && `（${r.reason}）`}
        </Typography>
      ))}
      {payment.refundPending && <Alert severity="warning">預約已取消，款項尚未退還。請決定退款金額，或標記不再退款。</Alert>}
      {payment.refundClosedAt && payment.refundableAmount > 0 && <Typography sx={{ fontSize: 13, color: 'sky.muted' }}>已標記不再退款（{new Date(payment.refundClosedAt).toLocaleString('zh-TW')}）</Typography>}
      {payment.status === 'paid' && payment.refundableAmount > 0 && can('payment:refund') && (
        <Stack sx={{ gap: 1.5 }}>
          <TextField
            label={`退款金額（最多 ${money(payment.refundableAmount)}）`}
            type="number"
            size="small"
            value={amount}
            disabled={busy}
            onChange={(e) => setAmount(e.target.value)}
            error={amount !== '' && !valid}
            slotProps={{ htmlInput: { min: 1, max: payment.refundableAmount, step: 1 } }}
          />
          <TextField label="原因（選填）" size="small" value={reason} disabled={busy} onChange={(e) => setReason(e.target.value)} slotProps={{ htmlInput: { maxLength: 500 } }} />
          <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
            <Button variant="contained" color="error" size="small" disabled={busy || !valid} onClick={() => void refund()}>
              {busy ? '處理中…' : '透過 LINE Pay 退款'}
            </Button>
            {payment.refundPending && (
              <Button size="small" disabled={busy} onClick={() => void close()}>
                不再退款
              </Button>
            )}
          </Box>
        </Stack>
      )}
      <ErrorText error={error} />
      {confirmDialog}
    </Stack>
  );
}
