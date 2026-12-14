import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import InputAdornment from '@mui/material/InputAdornment';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { CURRENCIES, formatMoney, fromMinorUnits, SERVICE_LIMITS, toMinorUnits, type Currency } from '@/shared';
import { useCallback, useEffect, useState } from 'react';
import { api, type Service, type ServiceInput } from '../api';
import { useConfirm } from '../components/ConfirmDialog';
import DataTable from '../components/DataTable';
import ErrorText from '../components/ErrorText';
import ImageUpload from '../components/ImageUpload';
import FormDialog from '../components/FormDialog';
import LineButton from '../components/LineButton';
import OrderButtons from '../components/OrderButtons';
import SectionHeading from '../components/SectionHeading';
import { useSession } from '../session';

export default function Services() {
  const { can } = useSession();
  const manage = can('booking-service:write');
  const [services, setServices] = useState<Service[]>([]);
  const [currency, setCurrency] = useState<Currency | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [editing, setEditing] = useState<Service | 'new' | null>(null);
  const [confirm, confirmDialog] = useConfirm();

  const load = useCallback(() => api.services().then(setServices).catch(setError), []);
  useEffect(() => {
    void load();
    // New services are priced in the tenant currency.
    api
      .settings()
      .then((s) => setCurrency(s.currency))
      .catch(setError);
  }, [load]);

  async function act(action: () => Promise<unknown>) {
    setError(null);
    try {
      await action();
      await load();
    } catch (err) {
      setError(err);
    }
  }

  async function remove(service: Service) {
    const ok = await confirm({
      title: `確定要刪除「${service.name}」？`,
      message: '刪除後無法復原。若只是暫時不開放預約，請改為停用。',
      confirmLabel: '刪除',
      danger: true,
    });
    if (ok) await act(() => api.deleteService(service.id));
  }

  return (
    <>
      <SectionHeading index="SERVICES" title="服務項目" action={manage && currency && <LineButton onClick={() => setEditing('new')}>新增服務</LineButton>} />
      <ErrorText error={error} />
      <DataTable
        rows={services}
        rowKey={(s) => s.id}
        emptyText="尚未建立服務"
        columns={[
          manage && {
            label: '順序',
            render: (s) => <OrderButtons items={services} item={s} label={s.name} onReorder={(ids) => void act(() => api.reorderServices(ids))} />,
          },
          {
            label: '服務',
            render: (s) => (
              <>
                <Box>{s.name}</Box>
                <ServiceImage serviceId={s.id} canUpload={manage} />
                {s.description && (
                  <Box sx={{ fontSize: 13, color: 'sky.muted', display: { xs: 'none', sm: 'block' }, whiteSpace: 'pre-line' }}>{s.description}</Box>
                )}
              </>
            ),
          },
          { label: '時長', render: (s) => <Duration service={s} />, sx: { whiteSpace: 'nowrap' } },
          { label: '價格', render: (s) => formatMoney(s.priceAmount, s.currency), align: 'right', sx: { whiteSpace: 'nowrap' } },
          {
            label: '開放預約',
            render: (s) =>
              manage ? (
                <Switch
                  checked={s.active}
                  onChange={(e) => void act(() => api.updateService(s.id, { active: e.target.checked }))}
                  slotProps={{ input: { 'aria-label': `${s.name} 開放預約` } }}
                />
              ) : s.active ? (
                '開放'
              ) : (
                '停用'
              ),
          },
          manage && {
            label: '操作',
            align: 'right',
            render: (s) => (
              <Box sx={{ whiteSpace: 'nowrap' }}>
                <Button size="small" onClick={() => setEditing(s)}>
                  編輯
                </Button>
                <Button size="small" color="error" onClick={() => void remove(s)}>
                  刪除
                </Button>
              </Box>
            ),
          },
        ]}
      />
      <Typography sx={{ mt: 2, fontSize: 13, color: 'sky.muted', letterSpacing: '.06em' }}>
        前後緩衝是服務前的準備與服務後的整理時間，期間不會被其他預約佔用，但不算在顧客的預約時間內。
      </Typography>

      {editing && currency && (
        <ServiceDialog
          service={editing === 'new' ? null : editing}
          currency={editing === 'new' ? currency : editing.currency}
          onClose={() => setEditing(null)}
          onSave={async (input) => {
            if (editing === 'new') await api.createService(input);
            else await api.updateService(editing.id, input);
            setEditing(null);
            await load();
          }}
        />
      )}
      {confirmDialog}
    </>
  );
}

function ServiceImage({ serviceId, canUpload }: { serviceId: string; canUpload: boolean }) {
  const load = useCallback(() => api.serviceImage(serviceId), [serviceId]);
  const upload = useCallback((file: File) => api.uploadServiceImage(serviceId, file), [serviceId]);
  return <ImageUpload label="服務圖片" load={load} upload={upload} canUpload={canUpload} />;
}

function Duration({ service: s }: { service: Service }) {
  const buffers = [s.bufferBeforeMin && `前 ${s.bufferBeforeMin}`, s.bufferAfterMin && `後 ${s.bufferAfterMin}`].filter(Boolean);
  return (
    <>
      {s.durationMin} 分鐘
      {buffers.length > 0 && <Box sx={{ fontSize: 13, color: 'sky.muted' }}>緩衝 {buffers.join('・')} 分鐘</Box>}
    </>
  );
}

type Props = {
  service: Service | null;
  currency: Currency;
  onClose: () => void;
  onSave: (input: ServiceInput) => Promise<void>;
};

const { name, description, durationMin, bufferMin, priceAmount } = SERVICE_LIMITS;
const inRange = (value: string, { min, max }: { min: number; max: number }) => /^\d+$/.test(value) && Number(value) >= min && Number(value) <= max;

function ServiceDialog({ service, currency, onClose, onSave }: Props) {
  const [form, setForm] = useState({
    name: service?.name ?? '',
    description: service?.description ?? '',
    durationMin: String(service?.durationMin ?? 60),
    bufferBeforeMin: String(service?.bufferBeforeMin ?? 0),
    bufferAfterMin: String(service?.bufferAfterMin ?? 0),
    price: service ? fromMinorUnits(service.priceAmount, currency) : '0',
    active: service?.active ?? true,
  });
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value });

  const price = toMinorUnits(form.price, currency);
  const errors = {
    durationMin: !inRange(form.durationMin, durationMin) && `請輸入 ${durationMin.min}～${durationMin.max} 分鐘`,
    bufferBeforeMin: !inRange(form.bufferBeforeMin, bufferMin) && `請輸入 ${bufferMin.min}～${bufferMin.max} 分鐘`,
    bufferAfterMin: !inRange(form.bufferAfterMin, bufferMin) && `請輸入 ${bufferMin.min}～${bufferMin.max} 分鐘`,
    price:
      (price === null || price > priceAmount.max) &&
      (CURRENCIES[currency].digits === 0 ? '請輸入整數金額' : `最多 ${CURRENCIES[currency].digits} 位小數`),
  };
  const invalid = !form.name.trim() || Object.values(errors).some(Boolean);

  return (
    <FormDialog
      title={service ? '編輯服務' : '新增服務'}
      submitLabel={service ? '儲存' : '新增'}
      disabled={invalid}
      maxWidth="sm"
      onClose={onClose}
      onSubmit={() =>
        onSave({
          name: form.name.trim(),
          description: form.description.trim(),
          durationMin: Number(form.durationMin),
          bufferBeforeMin: Number(form.bufferBeforeMin),
          bufferAfterMin: Number(form.bufferAfterMin),
          priceAmount: price!,
          active: form.active,
        })
      }
    >
      <TextField label="名稱" required value={form.name} onChange={set('name')} slotProps={{ htmlInput: { maxLength: name.max } }} />
      <TextField
        label="說明"
        multiline
        minRows={2}
        value={form.description}
        onChange={set('description')}
        slotProps={{ htmlInput: { maxLength: description.max } }}
      />
      <Stack direction={{ xs: 'column', sm: 'row' }} sx={{ gap: 2 }}>
        <TextField
          label="服務時長"
          type="number"
          required
          value={form.durationMin}
          onChange={set('durationMin')}
          error={!!errors.durationMin}
          helperText={errors.durationMin || ' '}
          slotProps={{ htmlInput: { min: durationMin.min, max: durationMin.max, step: 5 }, input: { endAdornment: <InputAdornment position="end">分鐘</InputAdornment> } }}
          sx={{ flex: 1 }}
        />
        <TextField
          label="價格"
          required
          value={form.price}
          onChange={set('price')}
          error={!!errors.price}
          helperText={errors.price || ' '}
          slotProps={{ htmlInput: { inputMode: 'decimal' }, input: { startAdornment: <InputAdornment position="start">{currency}</InputAdornment> } }}
          sx={{ flex: 1 }}
        />
      </Stack>
      <Stack direction={{ xs: 'column', sm: 'row' }} sx={{ gap: 2 }}>
        {(['bufferBeforeMin', 'bufferAfterMin'] as const).map((key) => (
          <TextField
            key={key}
            label={key === 'bufferBeforeMin' ? '前緩衝（準備）' : '後緩衝（整理）'}
            type="number"
            value={form[key]}
            onChange={set(key)}
            error={!!errors[key]}
            helperText={errors[key] || ' '}
            slotProps={{ htmlInput: { min: bufferMin.min, max: bufferMin.max, step: 5 }, input: { endAdornment: <InputAdornment position="end">分鐘</InputAdornment> } }}
            sx={{ flex: 1 }}
          />
        ))}
      </Stack>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <Switch checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} slotProps={{ input: { 'aria-label': '開放預約' } }} />
        <Typography>開放預約</Typography>
      </Box>
    </FormDialog>
  );
}
