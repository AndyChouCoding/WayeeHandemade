import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import { formatMoney } from '@/shared';
import { useCallback, useEffect, useState } from 'react';
import { api, type Member, type RefundPending as Item, type Staff } from '../api';
import ErrorText from '../components/ErrorText';
import { useSession } from '../session';
import BookingDetail from './calendar/BookingDetail';

/** Cancelled bookings paid with LINE Pay that still wait for a refund decision. */
export default function RefundPending() {
  const { can } = useSession();
  const [items, setItems] = useState<Item[] | null>(null);
  const [opened, setOpened] = useState<string | null>(null);
  const [staff, setStaff] = useState<Staff[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [error, setError] = useState<unknown>(null);
  const load = useCallback(() => api.refundPending().then(setItems).catch(setError), []);

  useEffect(() => {
    void load();
    Promise.all([api.staff(), can('member:read') ? api.members() : Promise.resolve([])])
      .then(([s, m]) => {
        setStaff(s);
        setMembers(m);
      })
      .catch(() => {});
  }, [load, can]);

  // The detail stays open after its refund decision empties the list.
  const detail = opened && <BookingDetail id={opened} staff={staff} members={members} editable={can('booking:write')} onClose={() => setOpened(null)} onChanged={() => void load()} />;
  if (!items?.length && !error) return detail || null;
  return (
    <Box sx={{ mt: 6 }} aria-label="待退款">
      <Typography sx={{ mb: 1, letterSpacing: '.16em' }}>待處理退款（{items?.length ?? 0}）</Typography>
      <Typography sx={{ mb: 2, fontSize: 13, color: 'sky.muted' }}>已以 LINE Pay 付款、之後取消的預約。請開啟預約，決定退款金額或標記不再退款。</Typography>
      <ErrorText error={error} />
      {items?.map((item) => (
        <Box key={item.bookingId} sx={{ display: 'flex', alignItems: 'center', gap: 2, py: 1.5, borderTop: 1, borderColor: 'sky.line', flexWrap: 'wrap' }}>
          <Typography sx={{ flex: '1 1 240px' }}>
            {item.startLocal.replace('T', ' ')}・{item.serviceName}・{item.customerName}
          </Typography>
          <Typography sx={{ color: 'sky.muted' }}>可退 {formatMoney(item.refundableAmount, item.currency)}</Typography>
          <Button size="small" onClick={() => setOpened(item.bookingId)}>
            開啟
          </Button>
        </Box>
      ))}
      {detail}
    </Box>
  );
}
