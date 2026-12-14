import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import Select from '@mui/material/Select';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { canManageRole, ROLES, type Role } from '@/shared';
import { useCallback, useEffect, useState } from 'react';
import { api, type Member } from '../api';
import { useConfirm } from '../components/ConfirmDialog';
import DataTable from '../components/DataTable';
import ErrorText from '../components/ErrorText';
import FormDialog from '../components/FormDialog';
import LineButton from '../components/LineButton';
import SectionHeading from '../components/SectionHeading';
import { ROLE_LABELS } from '../labels';
import { useSession } from '../session';

export default function Members() {
  const { me, can } = useSession();
  const myRole = me?.role;
  const manage = can('member:manage') && !!myRole;
  const [members, setMembers] = useState<Member[]>([]);
  const [error, setError] = useState<unknown>(null);
  const [adding, setAdding] = useState(false);
  const [confirm, confirmDialog] = useConfirm();

  const load = useCallback(() => api.members().then(setMembers).catch(setError), []);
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

  const assignable = myRole ? ROLES.filter((r) => canManageRole(myRole, r)) : [];
  const editable = (m: Member) => manage && m.userId !== me?.id && canManageRole(myRole!, m.role);

  async function remove(m: Member) {
    if (await confirm({ title: `確定要移除 ${m.name}？`, message: '移除後對方將無法再登入此商家。', confirmLabel: '移除', danger: true })) {
      await act(() => api.removeMember(m.id));
    }
  }

  return (
    <>
      <SectionHeading index="MEMBERS" title="成員" action={manage && <LineButton onClick={() => setAdding(true)}>新增成員</LineButton>} />
      <ErrorText error={error} />
      <DataTable
        rows={members}
        rowKey={(m) => m.id}
        columns={[
          {
            label: '姓名',
            render: (m) => (
              <>
                {m.name}
                {m.userId === me?.id && <Box component="span" sx={{ color: 'sky.muted', ml: 1, fontSize: 13 }}>（你）</Box>}
              </>
            ),
          },
          { label: 'Email', render: (m) => m.email, sx: { wordBreak: 'break-all' } },
          {
            label: '角色',
            render: (m) =>
              editable(m) ? (
                <Select size="small" value={m.role} onChange={(e) => void act(() => api.changeRole(m.id, e.target.value as Role))}>
                  {assignable.map((r) => (
                    <MenuItem key={r} value={r}>
                      {ROLE_LABELS[r]}
                    </MenuItem>
                  ))}
                </Select>
              ) : (
                ROLE_LABELS[m.role]
              ),
          },
          { label: '加入時間', hideOnMobile: true, render: (m) => new Date(m.createdAt).toLocaleDateString('zh-TW') },
          manage && {
            label: '操作',
            align: 'right',
            render: (m) =>
              editable(m) && (
                <Button size="small" color="error" onClick={() => void remove(m)}>
                  移除
                </Button>
              ),
          },
        ]}
      />
      <Typography sx={{ mt: 2, fontSize: 13, color: 'sky.muted', letterSpacing: '.06em' }}>
        擁有者由平台管理，如需更換請聯絡平台管理員。擁有者可管理管理員以下的成員，管理員可管理編輯與檢視者；任何人都不能變更自己的成員資格。
      </Typography>

      {adding && (
        <AddMemberDialog
          roles={assignable}
          onClose={() => setAdding(false)}
          onAdd={async (input) => {
            await api.addMember(input);
            setAdding(false);
            await load();
          }}
        />
      )}
      {confirmDialog}
    </>
  );
}

type AddInput = Parameters<typeof api.addMember>[0];

function AddMemberDialog({ roles, onClose, onAdd }: { roles: Role[]; onClose: () => void; onAdd: (input: AddInput) => Promise<void> }) {
  const [form, setForm] = useState({ email: '', name: '', role: (roles.includes('viewer') ? 'viewer' : roles[0]) as Role, password: '' });
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value });

  return (
    <FormDialog
      title="新增成員"
      submitLabel="新增"
      onClose={onClose}
      onSubmit={() => onAdd({ email: form.email, name: form.name, role: form.role, password: form.password })}
    >
      <TextField label="Email" type="email" required value={form.email} onChange={set('email')} />
      <TextField label="姓名" required value={form.name} onChange={set('name')} />
      <TextField select label="角色" value={form.role} onChange={set('role')}>
        {roles.map((r) => (
          <MenuItem key={r} value={r}>
            {ROLE_LABELS[r]}
          </MenuItem>
        ))}
      </TextField>
      <TextField
        label="初始密碼"
        type="password"
        value={form.password}
        onChange={set('password')}
        required
        helperText="至少 8 字元；請以安全方式交給對方，登入後可自行變更"
        slotProps={{ htmlInput: { minLength: 8, maxLength: 200 } }}
      />
    </FormDialog>
  );
}
