import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Dialog from '@mui/material/Dialog';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { CUSTOMER_LIMITS, formatMoney, normalizePhone } from '@/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type Booking, type Customer, type CustomerInput } from '../api';
import { useConfirm } from '../components/ConfirmDialog';
import DataTable from '../components/DataTable';
import ErrorText from '../components/ErrorText';
import FormDialog from '../components/FormDialog';
import LineButton from '../components/LineButton';
import SectionHeading from '../components/SectionHeading';
import { BOOKING_STATUS_LABELS } from '../labels';
import { useSession } from '../session';

const PAGE = 50;

export default function Customers() {
  const { can } = useSession();
  const manage = can('customer:write');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<'active' | 'inactive' | 'all'>('all');
  const [page, setPage] = useState({ items: [] as Customer[], total: 0, offset: 0 });
  const [error, setError] = useState<unknown>(null);
  const [editing, setEditing] = useState<Customer | 'new' | null>(null);
  const [viewing, setViewing] = useState<Customer | null>(null);
  const [confirm, confirmDialog] = useConfirm();
  const requestId = useRef(0);

  const load = useCallback(
    (offset = 0) => {
      const id = ++requestId.current;
      return api
        .customers(query.trim(), offset, PAGE, status)
        .then((r) => {
          if (id === requestId.current) setPage({ ...r, offset });
        })
        .catch((err) => {
          if (id === requestId.current) setError(err);
        });
    },
    [query, status],
  );
  // Search as the person types, after a short pause.
  useEffect(() => {
    const timer = setTimeout(() => void load(), 250);
    return () => {
      clearTimeout(timer);
      requestId.current++;
    };
  }, [load]);

  async function remove(customer: Customer) {
    if (customer.hasBookings) return;
    if (await confirm({ title: `永久刪除「${customer.name}」？`, message: '此顧客沒有預約紀錄。刪除後無法復原；若只是不再接受預約，請改用停用。', confirmLabel: '永久刪除', danger: true })) {
      setError(null);
      await api.deleteCustomer(customer.id).catch(setError);
      await load(page.offset);
    }
  }

  async function setActive(customer: Customer, active: boolean) {
    if (!active && !(await confirm({
      title: `停用「${customer.name}」？`,
      message: '停用後仍保留資料與預約紀錄，但不會出現在新增預約的顧客選擇中。之後可重新啟用。',
      confirmLabel: '停用',
      danger: true,
    }))) return;
    setError(null);
    await api.setCustomerActive(customer.id, active).catch(setError);
    await load(page.offset);
  }

  return (
    <>
      <SectionHeading index="CUSTOMERS" title="顧客" action={manage && <LineButton onClick={() => setEditing('new')}>新增顧客</LineButton>} />
      <Box sx={{ display: 'flex', gap: 2, mb: 3, flexWrap: 'wrap' }}>
        <TextField
          label="搜尋姓名、電話或 Email"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          size="small"
          sx={{ width: '100%', maxWidth: 360 }}
          slotProps={{ htmlInput: { maxLength: 100 } }}
        />
        <TextField select label="顧客狀態" value={status} onChange={(e) => setStatus(e.target.value as typeof status)} size="small" sx={{ minWidth: 150 }}>
          <MenuItem value="all">全部</MenuItem>
          <MenuItem value="active">啟用中</MenuItem>
          <MenuItem value="inactive">已停用</MenuItem>
        </TextField>
      </Box>
      <ErrorText error={error} />
      <DataTable
        rows={page.items}
        rowKey={(c) => c.id}
        emptyText={query ? '找不到符合的顧客' : '尚無顧客'}
        columns={[
          {
            label: '姓名',
            render: (c) => (
              <>
                <Box>{c.name}</Box>
                {c.note && <Box sx={{ fontSize: 13, color: 'sky.muted', display: { xs: 'none', sm: 'block' } }}>{c.note}</Box>}
              </>
            ),
          },
          { label: '電話', render: (c) => c.phone ?? '—', sx: { whiteSpace: 'nowrap' } },
          { label: 'Email', hideOnMobile: true, render: (c) => c.email ?? '—', sx: { wordBreak: 'break-all' } },
          { label: '狀態', render: (c) => <Chip size="small" label={c.active ? '啟用中' : '已停用'} color={c.active ? 'success' : 'default'} variant="outlined" /> },
          {
            label: '操作',
            align: 'right',
            render: (c) => (
              <Box sx={{ whiteSpace: 'nowrap' }}>
                <Button size="small" onClick={() => setViewing(c)}>
                  預約紀錄
                </Button>
                {manage && (
                  <>
                    <Button size="small" onClick={() => setEditing(c)}>
                      編輯
                    </Button>
                    <Button size="small" color={c.active ? 'warning' : 'success'} onClick={() => void setActive(c, !c.active)}>
                      {c.active ? '停用' : '重新啟用'}
                    </Button>
                    {c.hasBookings ? (
                      <Tooltip title="已有預約紀錄，僅能停用，不能永久刪除">
                        <span><Button size="small" disabled>不可刪除</Button></span>
                      </Tooltip>
                    ) : (
                      <Button size="small" color="error" onClick={() => void remove(c)}>
                        刪除
                      </Button>
                    )}
                  </>
                )}
              </Box>
            ),
          },
        ]}
      />
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, mt: 2, fontSize: 14, color: 'sky.muted' }}>
        <span>
          共 {page.total} 位{page.total > PAGE && `，第 ${page.offset + 1}–${Math.min(page.offset + PAGE, page.total)} 位`}
        </span>
        {page.offset > 0 && (
          <Button size="small" onClick={() => void load(page.offset - PAGE)}>
            上一頁
          </Button>
        )}
        {page.offset + PAGE < page.total && (
          <Button size="small" onClick={() => void load(page.offset + PAGE)}>
            下一頁
          </Button>
        )}
      </Box>

      {editing && (
        <CustomerDialog
          customer={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSave={async (input) => {
            if (editing === 'new') await api.createCustomer(input);
            else await api.updateCustomer(editing.id, input);
            setEditing(null);
            await load(page.offset);
          }}
        />
      )}
      {viewing && <BookingHistory customer={viewing} onClose={() => setViewing(null)} />}
      {confirmDialog}
    </>
  );
}

function CustomerDialog({ customer, onClose, onSave }: { customer: Customer | null; onClose: () => void; onSave: (input: CustomerInput) => Promise<void> }) {
  const [form, setForm] = useState({ name: customer?.name ?? '', phone: customer?.phone ?? '', email: customer?.email ?? '', note: customer?.note ?? '' });
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value });
  const phoneInvalid = form.phone.trim() !== '' && normalizePhone(form.phone) === null;
  const noContact = !form.phone.trim() && !form.email.trim();

  return (
    <FormDialog
      title={customer ? '編輯顧客' : '新增顧客'}
      submitLabel={customer ? '儲存' : '新增'}
      disabled={!form.name.trim() || phoneInvalid || noContact}
      onClose={onClose}
      onSubmit={() => onSave({ name: form.name.trim(), phone: form.phone.trim() || null, email: form.email.trim() || null, note: form.note.trim() })}
    >
      <TextField label="姓名" required value={form.name} onChange={set('name')} slotProps={{ htmlInput: { maxLength: CUSTOMER_LIMITS.name.max } }} />
      <TextField
        label="電話"
        value={form.phone}
        onChange={set('phone')}
        error={phoneInvalid}
        helperText={phoneInvalid ? '請輸入 6–20 位數字，可用 - 或空格分隔' : noContact ? '電話與 Email 至少填一項' : ' '}
        slotProps={{ htmlInput: { inputMode: 'tel' } }}
      />
      <TextField label="Email" type="email" value={form.email} onChange={set('email')} slotProps={{ htmlInput: { maxLength: CUSTOMER_LIMITS.email.max } }} />
      <TextField label="備註" multiline minRows={2} value={form.note} onChange={set('note')} slotProps={{ htmlInput: { maxLength: CUSTOMER_LIMITS.note.max } }} />
    </FormDialog>
  );
}

function BookingHistory({ customer, onClose }: { customer: Customer; onClose: () => void }) {
  const [bookings, setBookings] = useState<Booking[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    api.customerBookings(customer.id).then(setBookings).catch(setError);
  }, [customer.id]);

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="md">
      <DialogTitle sx={{ letterSpacing: '.2em' }}>{customer.name}・預約紀錄</DialogTitle>
      <DialogContent>
        <ErrorText error={error} />
        {bookings && (
          <DataTable
            size="small"
            rows={bookings}
            rowKey={(b) => b.id}
            emptyText="尚無預約"
            columns={[
              { label: '時間', render: (b) => `${b.startLocal.replace('T', ' ')}–${b.endLocal.slice(11)}`, sx: { whiteSpace: 'nowrap' } },
              { label: '服務', render: (b) => b.serviceName },
              { label: '狀態', render: (b) => BOOKING_STATUS_LABELS[b.status] },
              { label: '金額', align: 'right', render: (b) => formatMoney(b.priceAmount, b.currency) },
              { label: '來源', hideOnMobile: true, render: (b) => (b.source === 'public' ? '線上預約' : '後台') },
            ]}
          />
        )}
        <Typography sx={{ mt: 2, fontSize: 13, color: 'sky.muted' }}>最近 50 筆，時間以商家時區顯示。</Typography>
      </DialogContent>
    </Dialog>
  );
}
