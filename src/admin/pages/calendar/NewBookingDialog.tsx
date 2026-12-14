import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import FormControlLabel from '@mui/material/FormControlLabel';
import MenuItem from '@mui/material/MenuItem';
import Radio from '@mui/material/Radio';
import RadioGroup from '@mui/material/RadioGroup';
import TextField from '@mui/material/TextField';
import { formatMoney, normalizePhone } from '@/shared';
import { useEffect, useState } from 'react';
import { api, type Customer, type NewBooking, type Service, type Staff } from '../../api';
import FormDialog from '../../components/FormDialog';

type Props = {
  staff: Staff[];
  services: Service[];
  /** Prefilled from the clicked slot. */
  initial: { staffId: string; start: string };
  onClose: () => void;
  onCreated: () => void;
};

/** Books from the admin: any time (not only offered slots); the API refuses overlaps. */
export default function NewBookingDialog({ staff, services, initial, onClose, onCreated }: Props) {
  const [staffId, setStaffId] = useState(initial.staffId);
  const offered = services.filter((s) => staff.find((p) => p.id === staffId)?.serviceIds.includes(s.id));
  const [chosenService, setServiceId] = useState('');
  // The service list follows the chosen person; fall back to their first active service.
  const serviceId = offered.some((s) => s.id === chosenService) ? chosenService : (offered.find((s) => s.active)?.id ?? '');
  const [start, setStart] = useState(initial.start);
  const [mode, setMode] = useState<'existing' | 'new'>('existing');
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [newCustomer, setNewCustomer] = useState({ name: '', phone: '', email: '' });
  const [status, setStatus] = useState<'confirmed' | 'pending'>('confirmed');
  const [note, setNote] = useState('');

  const phoneInvalid = newCustomer.phone.trim() !== '' && normalizePhone(newCustomer.phone) === null;
  const customerReady =
    mode === 'existing' ? !!customer : !!newCustomer.name.trim() && !phoneInvalid && (!!newCustomer.phone.trim() || !!newCustomer.email.trim());

  const input = (): NewBooking => ({
    serviceId,
    staffId,
    start,
    status,
    note: note.trim(),
    ...(mode === 'existing'
      ? { customerId: customer!.id }
      : { customer: { name: newCustomer.name.trim(), phone: newCustomer.phone.trim() || null, email: newCustomer.email.trim() || null } }),
  });

  return (
    <FormDialog
      title="新增預約"
      submitLabel="新增"
      maxWidth="sm"
      disabled={!serviceId || !start || !customerReady}
      onClose={onClose}
      onSubmit={async () => {
        await api.createBooking(input());
        onCreated();
      }}
    >
      <TextField select label="員工" value={staffId} onChange={(e) => setStaffId(e.target.value)}>
        {staff.map((p) => (
          <MenuItem key={p.id} value={p.id}>
            {p.displayName}
          </MenuItem>
        ))}
      </TextField>
      <TextField
        select
        label="服務"
        value={serviceId}
        onChange={(e) => setServiceId(e.target.value)}
        helperText={offered.length === 0 ? '這位員工尚未設定可提供的服務' : ' '}
        error={offered.length === 0}
      >
        {offered.map((s) => (
          <MenuItem key={s.id} value={s.id}>
            {s.name}・{s.durationMin} 分鐘・{formatMoney(s.priceAmount, s.currency)}
            {!s.active && '（停用中）'}
          </MenuItem>
        ))}
      </TextField>
      <TextField
        label="開始時間"
        type="datetime-local"
        value={start}
        onChange={(e) => setStart(e.target.value)}
        helperText="商家時區；後台可預約班表以外的時間，但不能和同一位員工的其他預約重疊"
        slotProps={{ inputLabel: { shrink: true }, htmlInput: { step: 300 } }}
      />

      <RadioGroup row value={mode} onChange={(e) => setMode(e.target.value as 'existing' | 'new')}>
        <FormControlLabel value="existing" control={<Radio />} label="既有顧客" />
        <FormControlLabel value="new" control={<Radio />} label="新顧客" />
      </RadioGroup>
      {mode === 'existing' ? (
        <CustomerSearch value={customer} onChange={setCustomer} />
      ) : (
        <Box sx={{ display: 'grid', gap: 2 }}>
          <TextField label="姓名" required value={newCustomer.name} onChange={(e) => setNewCustomer({ ...newCustomer, name: e.target.value })} />
          <TextField
            label="電話"
            value={newCustomer.phone}
            onChange={(e) => setNewCustomer({ ...newCustomer, phone: e.target.value })}
            error={phoneInvalid}
            helperText={phoneInvalid ? '請輸入 6–20 位數字' : '電話與 Email 至少填一項；已有相同電話或 Email 的顧客會直接使用'}
          />
          <TextField label="Email" type="email" value={newCustomer.email} onChange={(e) => setNewCustomer({ ...newCustomer, email: e.target.value })} />
        </Box>
      )}

      <TextField select label="狀態" value={status} onChange={(e) => setStatus(e.target.value as 'confirmed' | 'pending')}>
        <MenuItem value="confirmed">已確認</MenuItem>
        <MenuItem value="pending">待確認</MenuItem>
      </TextField>
      <TextField label="備註" multiline minRows={2} value={note} onChange={(e) => setNote(e.target.value)} slotProps={{ htmlInput: { maxLength: 1000 } }} />
    </FormDialog>
  );
}

/** Search customers by name, phone or email as the person types. */
function CustomerSearch({ value, onChange }: { value: Customer | null; onChange: (c: Customer | null) => void }) {
  const [query, setQuery] = useState('');
  const [options, setOptions] = useState<Customer[]>([]);

  useEffect(() => {
    if (!query.trim()) return setOptions([]);
    let active = true;
    const timer = setTimeout(() => {
      api
        .customers(query.trim(), 0, 20, 'active')
        .then((r) => { if (active) setOptions(r.items); })
        .catch(() => { if (active) setOptions([]); });
    }, 250);
    return () => { active = false; clearTimeout(timer); };
  }, [query]);

  return (
    <Autocomplete
      options={options}
      value={value}
      onChange={(_, c) => onChange(c)}
      onInputChange={(_, text) => setQuery(text)}
      filterOptions={(o) => o}
      getOptionLabel={(c) => [c.name, c.phone, c.email].filter(Boolean).join('・')}
      isOptionEqualToValue={(a, b) => a.id === b.id}
      noOptionsText={query.trim() ? '找不到顧客，可改選「新顧客」' : '輸入姓名、電話或 Email'}
      renderInput={(params) => <TextField {...params} label="顧客" required />}
    />
  );
}
