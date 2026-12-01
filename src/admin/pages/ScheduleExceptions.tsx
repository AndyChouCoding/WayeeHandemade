import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { addDays, toZoned } from '@/shared';
import { useCallback, useEffect, useState } from 'react';
import { api, type ScheduleException, type ScheduleExceptionInput, type Staff } from '../api';
import { useConfirm } from '../components/ConfirmDialog';
import DataTable from '../components/DataTable';
import ErrorText from '../components/ErrorText';
import FormDialog from '../components/FormDialog';
import LineButton from '../components/LineButton';

const UPCOMING_DAYS = 180;
const KIND_LABELS = { off: '休假', extra: '加班' } as const;

/** "2026-12-24T09:00" → "2026-12-24 09:00" */
const show = (local: string) => local.replace('T', ' ');

type Props = { staff: Staff[]; timezone: string; editable: boolean };

/** Upcoming time off, extra hours and closures, in the tenant time zone. */
export default function ScheduleExceptions({ staff, timezone, editable }: Props) {
  const [items, setItems] = useState<ScheduleException[]>([]);
  const [error, setError] = useState<unknown>(null);
  const [adding, setAdding] = useState(false);
  const [confirm, confirmDialog] = useConfirm();
  const today = toZoned(new Date(), timezone).date;

  const load = useCallback(
    () =>
      api
        .scheduleExceptions(today, addDays(today, UPCOMING_DAYS))
        .then(setItems)
        .catch(setError),
    [today],
  );
  useEffect(() => void load(), [load]);

  const name = (id: string | null) => (id === null ? '全店公休' : (staff.find((s) => s.id === id)?.displayName ?? '—'));

  async function remove(item: ScheduleException) {
    if (await confirm({ title: '確定要刪除？', message: `${name(item.staffId)}・${show(item.startLocal)} – ${show(item.endLocal)}`, confirmLabel: '刪除', danger: true })) {
      setError(null);
      await api.removeScheduleException(item.id).catch(setError);
      await load();
    }
  }

  return (
    <Box component="section" sx={{ mt: 8 }}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 2, flexWrap: 'wrap', mb: 3 }}>
        <Box>
          <Typography sx={{ letterSpacing: '.16em' }}>休假與公休</Typography>
          <Typography sx={{ fontSize: 13, color: 'sky.muted', mt: 0.5 }}>未來 {UPCOMING_DAYS} 天・{timezone}</Typography>
        </Box>
        {editable && <LineButton onClick={() => setAdding(true)}>新增</LineButton>}
      </Box>
      <ErrorText error={error} />
      <DataTable
        size="small"
        rows={items}
        rowKey={(e) => e.id}
        emptyText="沒有安排"
        columns={[
          { label: '對象', render: (e) => name(e.staffId) },
          { label: '類型', render: (e) => (e.staffId === null ? '公休' : KIND_LABELS[e.kind]) },
          { label: '時間', render: (e) => `${show(e.startLocal)} – ${show(e.endLocal)}`, sx: { whiteSpace: 'nowrap' } },
          { label: '備註', hideOnMobile: true, render: (e) => e.note || '—' },
          editable && {
            label: '',
            align: 'right',
            render: (e) => (
              <Button size="small" color="error" onClick={() => void remove(e)}>
                刪除
              </Button>
            ),
          },
        ]}
      />

      {adding && (
        <ExceptionDialog
          staff={staff}
          today={today}
          onClose={() => setAdding(false)}
          onSave={async (input) => {
            await api.addScheduleException(input);
            setAdding(false);
            await load();
          }}
        />
      )}
      {confirmDialog}
    </Box>
  );
}

function ExceptionDialog({ staff, today, onClose, onSave }: { staff: Staff[]; today: string; onClose: () => void; onSave: (input: ScheduleExceptionInput) => Promise<void> }) {
  const [form, setForm] = useState({ staffId: '', kind: 'off' as 'off' | 'extra', start: `${today}T00:00`, end: `${addDays(today, 1)}T00:00`, note: '' });
  const tenantWide = form.staffId === '';
  const invalid = !form.start || !form.end || form.end <= form.start;

  return (
    <FormDialog
      title="新增休假／公休"
      submitLabel="新增"
      disabled={invalid}
      onClose={onClose}
      onSubmit={() => onSave({ staffId: tenantWide ? null : form.staffId, kind: tenantWide ? 'off' : form.kind, start: form.start, end: form.end, note: form.note.trim() })}
    >
      <TextField select label="對象" value={form.staffId} onChange={(e) => setForm({ ...form, staffId: e.target.value })}>
        <MenuItem value="">全店公休</MenuItem>
        {staff.map((s) => (
          <MenuItem key={s.id} value={s.id}>
            {s.displayName}
          </MenuItem>
        ))}
      </TextField>
      {!tenantWide && (
        <TextField select label="類型" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as 'off' | 'extra' })} helperText="加班：在每週班表以外額外開放預約">
          <MenuItem value="off">休假</MenuItem>
          <MenuItem value="extra">加班</MenuItem>
        </TextField>
      )}
      {/* datetime-local values are wall-clock times without a zone: the API reads them in the tenant time zone. */}
      <TextField label="開始" type="datetime-local" value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value })} slotProps={{ inputLabel: { shrink: true } }} />
      <TextField
        label="結束（不含）"
        type="datetime-local"
        value={form.end}
        onChange={(e) => setForm({ ...form, end: e.target.value })}
        error={invalid}
        helperText={invalid ? '結束必須晚於開始' : '整天休假：結束填隔天 00:00'}
        slotProps={{ inputLabel: { shrink: true } }}
      />
      <TextField label="備註" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} slotProps={{ htmlInput: { maxLength: 500 } }} />
    </FormDialog>
  );
}
