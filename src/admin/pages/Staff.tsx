import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import FormGroup from '@mui/material/FormGroup';
import MenuItem from '@mui/material/MenuItem';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { STAFF_LIMITS } from '@/shared';
import { useCallback, useEffect, useState } from 'react';
import { api, type Member, type Service, type Staff, type StaffInput } from '../api';
import { useConfirm } from '../components/ConfirmDialog';
import DataTable from '../components/DataTable';
import ErrorText from '../components/ErrorText';
import FormDialog from '../components/FormDialog';
import LineButton from '../components/LineButton';
import OrderButtons from '../components/OrderButtons';
import SectionHeading from '../components/SectionHeading';
import ScheduleExceptions from './ScheduleExceptions';
import WeeklyHoursDialog from './WeeklyHoursDialog';
import { useSession } from '../session';

export default function StaffPage() {
  const { can } = useSession();
  const manage = can('staff:write');
  const editSchedules = can('schedule:write');
  const [staff, setStaff] = useState<Staff[]>([]);
  const [services, setServices] = useState<Service[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [error, setError] = useState<unknown>(null);
  const [editing, setEditing] = useState<Staff | 'new' | null>(null);
  const [scheduling, setScheduling] = useState<Staff | null>(null);
  const [timezone, setTimezone] = useState<string | null>(null);
  const [confirm, confirmDialog] = useConfirm();

  const load = useCallback(async () => {
    try {
      const [s, sv, m, settings] = await Promise.all([api.staff(), api.services(), api.members(), api.settings()]);
      setStaff(s);
      setServices(sv);
      setMembers(m);
      setTimezone(settings.timezone);
    } catch (err) {
      setError(err);
    }
  }, []);
  useEffect(() => void load(), [load]);

  async function act(action: () => Promise<unknown>) {
    setError(null);
    try {
      await action();
      await load();
    } catch (err) {
      setError(err);
    }
  }

  async function remove(person: Staff) {
    const ok = await confirm({
      title: `確定要刪除「${person.displayName}」？`,
      message: '刪除後無法復原。若只是暫時不接受預約，請改為停用。',
      confirmLabel: '刪除',
      danger: true,
    });
    if (ok) await act(() => api.deleteStaff(person.id));
  }

  const serviceName = new Map(services.map((s) => [s.id, s.name]));
  const memberName = new Map(members.map((m) => [m.userId, m.name]));

  return (
    <>
      <SectionHeading
        index="STAFF"
        title="員工"
        action={
          manage && (
            <LineButton onClick={() => setEditing('new')}>
              新增員工
            </LineButton>
          )
        }
      />
      <ErrorText error={error} />
      <DataTable
        rows={staff}
        rowKey={(s) => s.id}
        emptyText="尚未建立員工"
        columns={[
          manage && {
            label: '順序',
            render: (s) => <OrderButtons items={staff} item={s} label={s.displayName} onReorder={(ids) => void act(() => api.reorderStaff(ids))} />,
          },
          {
            label: '員工',
            render: (s) => (
              <>
                <Box>{s.displayName}</Box>
                {s.title && <Box sx={{ fontSize: 13, color: 'sky.muted' }}>{s.title}</Box>}
              </>
            ),
          },
          {
            label: '提供的服務',
            render: (s) => (s.serviceIds.length ? s.serviceIds.map((id) => serviceName.get(id)).join('、') : <Box sx={{ color: 'sky.muted' }}>未設定</Box>),
          },
          {
            label: '後台帳號',
            hideOnMobile: true,
            render: (s) => (s.userId ? (memberName.get(s.userId) ?? '—') : <Box sx={{ color: 'sky.muted' }}>未連結</Box>),
          },
          {
            label: '接受預約',
            render: (s) =>
              manage ? (
                <Switch
                  checked={s.active}
                  onChange={(e) => void act(() => api.updateStaff(s.id, { active: e.target.checked }))}
                  slotProps={{ input: { 'aria-label': `${s.displayName} 接受預約` } }}
                />
              ) : s.active ? (
                '接受'
              ) : (
                '停用'
              ),
          },
          {
            label: '操作',
            align: 'right',
            render: (s) => (
              <Box sx={{ whiteSpace: 'nowrap' }}>
                <Button size="small" onClick={() => setScheduling(s)}>
                  班表
                </Button>
                {manage && (
                  <>
                    <Button size="small" onClick={() => setEditing(s)}>
                      編輯
                    </Button>
                    <Button size="small" color="error" onClick={() => void remove(s)}>
                      刪除
                    </Button>
                  </>
                )}
              </Box>
            ),
          },
        ]}
      />
      <Typography sx={{ mt: 2, fontSize: 13, color: 'sky.muted', letterSpacing: '.06em' }}>
        員工不一定要有後台帳號；連結帳號後，該成員之後可以查看自己的預約。
      </Typography>

      {timezone && <ScheduleExceptions staff={staff} timezone={timezone} editable={editSchedules} />}

      {scheduling && timezone && <WeeklyHoursDialog person={scheduling} editable={editSchedules} timezone={timezone} onClose={() => setScheduling(null)} />}
      {editing && (
        <StaffDialog
          person={editing === 'new' ? null : editing}
          services={services}
          // A member can be linked to one staff record: offer the free ones and this person's own.
          members={members.filter((m) => !staff.some((s) => s.userId === m.userId && s !== editing))}
          onClose={() => setEditing(null)}
          onSave={async (input) => {
            if (editing === 'new') await api.createStaff(input);
            else await api.updateStaff(editing.id, input);
            setEditing(null);
            await load();
          }}
        />
      )}
      {confirmDialog}
    </>
  );
}

type Props = {
  person: Staff | null;
  services: Service[];
  members: Member[];
  onClose: () => void;
  onSave: (input: StaffInput) => Promise<void>;
};

function StaffDialog({ person, services, members, onClose, onSave }: Props) {
  const [form, setForm] = useState<StaffInput>({
    displayName: person?.displayName ?? '',
    title: person?.title ?? '',
    userId: person?.userId ?? null,
    active: person?.active ?? true,
    serviceIds: person?.serviceIds ?? [],
  });
  const toggle = (id: string, on: boolean) =>
    setForm({ ...form, serviceIds: on ? [...form.serviceIds, id] : form.serviceIds.filter((s) => s !== id) });

  return (
    <FormDialog
      title={person ? '編輯員工' : '新增員工'}
      submitLabel={person ? '儲存' : '新增'}
      disabled={!form.displayName.trim()}
      onClose={onClose}
      onSubmit={() => onSave({ ...form, displayName: form.displayName.trim(), title: form.title.trim() })}
    >
      <TextField
        label="顯示名稱"
        required
        value={form.displayName}
        onChange={(e) => setForm({ ...form, displayName: e.target.value })}
        helperText="顧客預約時看到的名字"
        slotProps={{ htmlInput: { maxLength: STAFF_LIMITS.displayName.max } }}
      />
      <TextField
        label="職稱"
        value={form.title}
        onChange={(e) => setForm({ ...form, title: e.target.value })}
        slotProps={{ htmlInput: { maxLength: STAFF_LIMITS.title.max } }}
      />
      <TextField
        select
        label="後台帳號"
        value={form.userId ?? ''}
        onChange={(e) => setForm({ ...form, userId: e.target.value || null })}
        helperText="選填：連結一位成員"
      >
        <MenuItem value="">不連結</MenuItem>
        {members.map((m) => (
          <MenuItem key={m.userId} value={m.userId}>
            {m.name}（{m.email}）
          </MenuItem>
        ))}
      </TextField>
      <Box>
        <Typography sx={{ fontSize: 14, color: 'sky.muted', mb: 0.5 }}>提供的服務</Typography>
        {services.length === 0 ? (
          <Typography sx={{ fontSize: 14 }}>尚未建立服務</Typography>
        ) : (
          <FormGroup>
            {services.map((s) => (
              <FormControlLabel
                key={s.id}
                control={<Checkbox checked={form.serviceIds.includes(s.id)} onChange={(e) => toggle(s.id, e.target.checked)} />}
                label={s.active ? s.name : `${s.name}（停用中）`}
              />
            ))}
          </FormGroup>
        )}
      </Box>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <Switch checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} slotProps={{ input: { 'aria-label': '接受預約' } }} />
        <Typography>接受預約</Typography>
      </Box>
    </FormDialog>
  );
}
