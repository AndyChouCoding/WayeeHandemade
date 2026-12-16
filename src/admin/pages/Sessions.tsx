import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import CircularProgress from '@mui/material/CircularProgress';
import Drawer from '@mui/material/Drawer';
import FormControlLabel from '@mui/material/FormControlLabel';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { addDays, openSlots, parseLocalDateTime, formatLocalDateTime, toZoned, weekdayOf } from '@/shared';
import { useCallback, useEffect, useState } from 'react';
import { api, type ClassSession, type Course, type Member, type SessionBookingInput, type SessionDetail, type SessionInput } from '../api';
import { useConfirm } from '../components/ConfirmDialog';
import ErrorText from '../components/ErrorText';
import FormDialog from '../components/FormDialog';
import LineButton from '../components/LineButton';
import SectionHeading from '../components/SectionHeading';
import { BOOKING_STATUS_LABELS } from '../labels';
import { useSession } from '../session';
import BookingDetail from './calendar/BookingDetail';
import { readPrice } from './Courses';

const KINDS = { fixed: '固定課程', open: '整天開放（自選時段與作品）', market: '市集擺攤（不開放預約）' } as const;
const day = (local: string) => `${local.slice(5, 10).replace('-', '/')}（${'日一二三四五六'[weekdayOf(local.slice(0, 10))]}）`;
const monthEnd = (month: string) => addDays(`${addDays(`${month}-01`, 31).slice(0, 7)}-01`, -1);

/** Class sessions by month: schedule, seats, and who booked. */
export default function Sessions() {
  const { can } = useSession();
  const editable = can('schedule:write');
  const [timezone, setTimezone] = useState('');
  const [month, setMonth] = useState('');
  const [capacity, setCapacity] = useState('');
  const [savedCapacity, setSavedCapacity] = useState('');
  const [courses, setCourses] = useState<Course[]>([]);
  const [items, setItems] = useState<ClassSession[]>();
  const [error, setError] = useState<unknown>(null);
  const [editing, setEditing] = useState<{ id?: string; input: SessionInput } | null>(null);
  const [opened, setOpened] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([api.settings(), api.courses()]).then(([settings, list]) => {
      setTimezone(settings.timezone); setCapacity(String(settings.classCapacity)); setSavedCapacity(String(settings.classCapacity)); setCourses(list);
      setMonth(toZoned(new Date(), settings.timezone).date.slice(0, 7));
    }).catch(setError);
  }, []);
  const load = useCallback(async () => {
    if (/^\d{4}-\d{2}$/.test(month)) await api.sessions(`${month}-01`, monthEnd(month)).then(setItems).catch(setError);
  }, [month]);
  useEffect(() => void load(), [load]);

  const fresh = (): SessionInput => {
    const today = toZoned(new Date(), timezone).date;
    const date = month === today.slice(0, 7) ? today : `${month}-01`;
    return { kind: 'fixed', courseId: courses[0]?.id ?? null, title: '', start: `${date}T14:00`, end: `${date}T16:00`, capacity: null, reserved: 0, priceAmount: null, priceText: '', choices: [], featured: false, note: '' };
  };
  const inputOf = (s: ClassSession): SessionInput => ({ kind: s.kind, courseId: s.courseId, title: s.title, start: s.start, end: s.end, capacity: s.capacity, reserved: s.reserved, priceAmount: s.priceAmount, priceText: s.priceText, choices: s.choices, featured: s.featured, note: s.note });

  return <>
    <SectionHeading index="SESSIONS" title="場次" action={editable && month && <LineButton onClick={() => setEditing({ input: fresh() })}>新增場次</LineButton>} />
    <ErrorText error={error} />
    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 2, alignItems: 'flex-start', mb: 3 }}>
      <TextField label="月份" type="month" value={month} onChange={(e) => { setItems(undefined); setMonth(e.target.value); }} slotProps={{ inputLabel: { shrink: true } }} />
      <TextField label="教室座位數" type="number" value={capacity} disabled={!can('settings:write')} onChange={(e) => setCapacity(e.target.value)} helperText="同一時間的所有場次共用" sx={{ width: 200 }} slotProps={{ htmlInput: { min: 1, max: 200 } }} />
      {capacity !== savedCapacity && <Button disabled={!(Number(capacity) >= 1 && Number(capacity) <= 200)} onClick={() => { setError(null); api.updateSettings({ classCapacity: Number(capacity) }).then(() => { setSavedCapacity(capacity); return load(); }).catch(setError); }}>儲存座位數</Button>}
    </Box>
    {!items && !error && <CircularProgress aria-label="載入場次" />}
    {items?.length === 0 && <Typography role="status">這個月沒有場次。</Typography>}
    {items?.map((s) => (
      <Box key={s.id} sx={{ borderTop: 1, borderColor: 'sky.line', py: 1.5, display: 'flex', gap: 2, flexWrap: 'wrap', alignItems: 'center', opacity: s.status === 'cancelled' ? 0.6 : 1 }}>
        <Box sx={{ width: 150 }}>{day(s.start)}<Box sx={{ fontSize: 14, color: 'sky.muted' }}>{s.start.slice(11)}–{s.end.slice(11)}</Box></Box>
        <Box sx={{ flex: 1, minWidth: 180 }}>
          <Typography>{s.name}{s.featured && '　★ 主打'}</Typography>
          <Typography variant="body2">{s.status === 'cancelled' ? '已取消' : s.kind === 'market' ? '市集' : `已預約 ${s.booked} 人${s.reserved ? `＋其他管道 ${s.reserved} 人` : ''}／名額 ${s.seats}`}</Typography>
        </Box>
        {s.kind !== 'market' && can('booking:read') && <Button size="small" aria-label={`名單 ${s.name} ${s.start}`} onClick={() => setOpened(s.id)}>名單</Button>}
        {editable && <>
          {s.status === 'scheduled' && <Button size="small" aria-label={`編輯 ${s.name} ${s.start}`} onClick={() => setEditing({ id: s.id, input: inputOf(s) })}>編輯</Button>}
          <Button size="small" aria-label={`複製 ${s.name} ${s.start}`} onClick={() => setEditing({ input: { ...inputOf(s), start: `${addDays(s.start.slice(0, 10), 7)}${s.start.slice(10)}`, end: `${addDays(s.end.slice(0, 10), 7)}${s.end.slice(10)}`, reserved: 0, note: '' } })}>複製到下週</Button>
        </>}
      </Box>
    ))}
    {editing && <SessionForm {...editing} courses={courses} onClose={() => setEditing(null)} onSave={async (input) => {
      await api.saveSession(input, editing.id);
      setEditing(null);
      if (input.start.slice(0, 7) === month) await load(); else { setItems(undefined); setMonth(input.start.slice(0, 7)); }
    }} />}
    {opened && <Roster key={opened} id={opened} timezone={timezone} courses={courses} onClose={() => setOpened(null)} onChanged={() => void load()} />}
  </>;
}

function SessionForm({ id, input, courses, onClose, onSave }: { id?: string; input: SessionInput; courses: Course[]; onClose: () => void; onSave: (input: SessionInput) => Promise<void> }) {
  const [form, setForm] = useState(input);
  const [price, setPrice] = useState(input.priceAmount === null ? input.priceText : String(input.priceAmount));
  const [category, setCategory] = useState('');
  const set = (values: Partial<SessionInput>) => setForm((f) => ({ ...f, ...values }));
  const suggestions = [...new Set(courses.flatMap((c) => c.tags))].filter((t) => !form.choices.some((c) => c.category === t));
  const addCategory = () => { const name = category.trim(); if (name && !form.choices.some((c) => c.category === name)) set({ choices: [...form.choices, { category: name, courseIds: [] }] }); setCategory(''); };
  const incomplete = !form.start || !form.end || form.end <= form.start || (!form.courseId && !form.title.trim()) || (form.kind === 'open' && !form.choices.length);
  return (
    <FormDialog title={id ? '編輯場次' : '新增場次'} maxWidth="sm" disabled={incomplete} onClose={onClose} onSubmit={() => onSave({ ...form, ...(form.kind === 'fixed' ? readPrice(price) : { priceAmount: null, priceText: '' }) })}>
      <TextField select label="類型" value={form.kind} onChange={(e) => set({ kind: e.target.value as SessionInput['kind'], ...(e.target.value !== 'fixed' && { courseId: null }) })}>
        {Object.entries(KINDS).map(([value, label]) => <MenuItem key={value} value={value}>{label}</MenuItem>)}
      </TextField>
      {form.kind === 'fixed' && <TextField select label="課程" value={form.courseId ?? ''} onChange={(e) => set({ courseId: e.target.value || null })}>
        <MenuItem value="">不指定課程（自行填標題）</MenuItem>
        {courses.map((c) => <MenuItem key={c.id} value={c.id}>{c.name}{!c.published && '（未上架）'}</MenuItem>)}
      </TextField>}
      <TextField label={form.courseId ? '標題（選填，留空用課程名稱）' : '標題'} required={!form.courseId} value={form.title} onChange={(e) => set({ title: e.target.value })} slotProps={{ htmlInput: { maxLength: 100 } }} />
      <TextField label="開始" type="datetime-local" required value={form.start} onChange={(e) => set({ start: e.target.value })} slotProps={{ inputLabel: { shrink: true } }} />
      <TextField label="結束" type="datetime-local" required value={form.end} error={!!form.end && form.end <= form.start} onChange={(e) => set({ end: e.target.value })} helperText={form.kind === 'fixed' ? '用來計算教室座位，不會顯示在網站上' : undefined} slotProps={{ inputLabel: { shrink: true } }} />
      {form.kind === 'open' && <Box component="fieldset" sx={{ border: 1, borderColor: 'sky.line', m: 0, p: 2 }}>
        <legend>可選的手作項目與作品</legend>
        {form.choices.map((c, i) => <Box key={c.category} sx={{ mb: 2 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}><strong>{c.category}</strong><Button size="small" color="error" onClick={() => set({ choices: form.choices.filter((_, n) => n !== i) })}>移除項目</Button></Box>
          <TextField select fullWidth size="small" label="作品（可複選；不選代表現場討論）" value={c.courseIds} onChange={(e) => { const value = e.target.value as unknown as string[]; set({ choices: form.choices.map((x, n) => (n === i ? { ...x, courseIds: value } : x)) }); }} slotProps={{ select: { multiple: true } }}>
            {courses.map((w) => <MenuItem key={w.id} value={w.id}>{w.name}</MenuItem>)}
          </TextField>
        </Box>)}
        <Box sx={{ display: 'flex', gap: 1 }}>
          <TextField size="small" fullWidth label="新增手作項目" value={category} onChange={(e) => setCategory(e.target.value)} slotProps={{ htmlInput: { maxLength: 30, list: 'craft-names' } }} />
          <datalist id="craft-names">{suggestions.map((t) => <option key={t} value={t} />)}</datalist>
          <Button onClick={addCategory} disabled={!category.trim()}>加入</Button>
        </Box>
      </Box>}
      {form.kind === 'fixed' && <TextField label="費用（每人，留空用課程費用）" value={price} onChange={(e) => setPrice(e.target.value)} helperText="數字或文字，例如 490 或 依作品而定" slotProps={{ htmlInput: { maxLength: 100 } }} />}
      {form.kind !== 'market' && <>
        <TextField label="本場名額（選填）" type="number" value={form.capacity ?? ''} onChange={(e) => set({ capacity: e.target.value ? Number(e.target.value) : null })} helperText="留空用教室座位數；一對一課程可填 1" slotProps={{ htmlInput: { min: 1, max: 200 } }} />
        <TextField label="其他管道已預約人數" type="number" value={form.reserved} onChange={(e) => set({ reserved: Number(e.target.value) || 0 })} helperText="LINE、電話等，會先保留座位" slotProps={{ htmlInput: { min: 0, max: 200 } }} />
      </>}
      <TextField label="內部備註（不會公開）" multiline minRows={2} value={form.note} onChange={(e) => set({ note: e.target.value })} slotProps={{ htmlInput: { maxLength: 1000 } }} />
      <FormControlLabel control={<Switch checked={form.featured} onChange={(e) => set({ featured: e.target.checked })} />} label="主打（在課表上醒目顯示）" />
    </FormDialog>
  );
}

function Roster({ id, timezone, courses, onClose, onChanged }: { id: string; timezone: string; courses: Course[]; onClose: () => void; onChanged: () => void }) {
  const { can } = useSession();
  const [session, setSession] = useState<SessionDetail>();
  const [members, setMembers] = useState<Member[]>([]);
  const [error, setError] = useState<unknown>(null);
  const [adding, setAdding] = useState(false);
  const [booking, setBooking] = useState<string | null>(null);
  const [confirm, confirmDialog] = useConfirm();
  const load = useCallback(() => api.session(id).then(setSession).catch(setError), [id]);
  useEffect(() => { void load(); api.members().then(setMembers).catch(() => {}); }, [load]);
  const active = session?.bookings.filter((b) => b.status !== 'cancelled') ?? [];

  async function end(action: 'cancel' | 'delete') {
    const ok = await confirm({
      title: action === 'cancel' ? '確定要取消場次？' : '確定要刪除場次？',
      message: action === 'cancel' ? `${active.length ? `目前 ${active.length} 筆預約會一併取消，並寄信通知顧客。` : '目前沒有人預約。'}取消後無法復原。` : '沒有任何預約紀錄的場次才能刪除。',
      confirmLabel: action === 'cancel' ? '取消場次' : '刪除場次', danger: true,
    });
    if (!ok) return;
    setError(null);
    try { if (action === 'cancel') await api.cancelSession(id); else await api.deleteSession(id); onChanged(); onClose(); } catch (err) { setError(err); }
  }

  return (
    <Drawer anchor="right" open onClose={onClose} slotProps={{ paper: { sx: { width: { xs: '100%', sm: 480 }, bgcolor: 'sky.bg', p: 3 } } }}>
      <Box sx={{ display: 'flex', justifyContent: 'flex-end' }}><Button onClick={onClose}>關閉</Button></Box>
      <ErrorText error={error} />
      {session && <Stack sx={{ gap: 2 }}>
        <Box><Typography sx={{ fontSize: 20 }}>{session.name}</Typography><Typography sx={{ color: 'sky.muted' }}>{day(session.start)} {session.start.slice(11)}–{session.end.slice(11)}・已預約 {session.booked} 人{session.reserved > 0 && `＋其他管道 ${session.reserved} 人`}／名額 {session.seats}</Typography></Box>
        {session.note && <Typography sx={{ whiteSpace: 'pre-wrap', bgcolor: 'sky.paper', p: 2 }}>備註：{session.note}</Typography>}
        {!session.bookings.length && <Typography role="status">還沒有線上預約。</Typography>}
        {session.bookings.map((b) => <Box key={b.id} sx={{ borderTop: 1, borderColor: 'sky.line', pt: 1.5, display: 'flex', justifyContent: 'space-between', gap: 1 }}>
          <Box sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>
            <Typography>{b.customer.name}・{b.people} 人{b.status !== 'confirmed' && `（${BOOKING_STATUS_LABELS[b.status]}）`}</Typography>
            <Typography variant="body2">{[session.kind === 'open' && `${b.startLocal.slice(11)} ${b.serviceName.split('｜').at(-1)}`, b.lineName && `LINE：${b.lineName}`, b.customer.phone, b.customer.email].filter(Boolean).join('・')}</Typography>
            {b.note && <Typography variant="body2">「{b.note}」</Typography>}
          </Box>
          <Button size="small" onClick={() => setBooking(b.id)} aria-label={`${b.customer.name} 的預約詳情`}>詳情</Button>
        </Box>)}
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, pt: 1 }}>
          {session.status === 'scheduled' && can('booking:write') && <LineButton onClick={() => setAdding(true)}>加入顧客</LineButton>}
          {session.status === 'scheduled' && can('schedule:write') && can('booking:write') && <Button color="error" onClick={() => void end('cancel')}>取消場次</Button>}
          {!session.bookings.length && can('schedule:write') && <Button color="error" onClick={() => void end('delete')}>刪除場次</Button>}
        </Box>
      </Stack>}
      {adding && session && <AddCustomer session={session} timezone={timezone} courses={courses} onClose={() => setAdding(false)} onSave={async (input) => { setSession(await api.bookSession(id, input)); setAdding(false); onChanged(); }} />}
      {booking && <BookingDetail id={booking} staff={[]} members={members} editable={can('booking:write')} onClose={() => setBooking(null)} onChanged={() => { void load(); onChanged(); }} />}
      {confirmDialog}
    </Drawer>
  );
}

function AddCustomer({ session, timezone, courses, onClose, onSave }: { session: SessionDetail; timezone: string; courses: Course[]; onClose: () => void; onSave: (input: SessionBookingInput) => Promise<void> }) {
  const [form, setForm] = useState({ name: '', phone: '', email: '', lineName: '', note: '', people: '1', start: '', category: session.choices[0]?.category ?? '', courseId: '', allowOverbook: false });
  const set = (values: Partial<typeof form>) => setForm((f) => ({ ...f, ...values }));
  const open = session.kind === 'open';
  const [from, to] = [parseLocalDateTime(session.start, timezone), parseLocalDateTime(session.end, timezone)];
  const slots = open && from && to ? openSlots(from, to) : [];
  const works = courses.filter((c) => c.published && session.choices.find((x) => x.category === form.category)?.courseIds.includes(c.id));
  const missing = !form.name.trim() || (!form.phone.trim() && !form.email.trim()) || (open && (!form.start || !form.category || (works.length > 0 && !form.courseId)));
  return (
    <FormDialog title="加入顧客" submitLabel="加入" disabled={missing} onClose={onClose} onSubmit={() => onSave({
      people: Number(form.people), customer: { name: form.name.trim(), ...(form.email.trim() && { email: form.email.trim() }), ...(form.phone.trim() && { phone: form.phone.trim() }) }, lineName: form.lineName.trim(), note: form.note.trim(), allowOverbook: form.allowOverbook,
      ...(open && { start: form.start, category: form.category, ...(form.courseId && { courseId: form.courseId }) }),
    })}>
      {open && <>
        <TextField select required label="時段" value={form.start} onChange={(e) => set({ start: e.target.value })}>{slots.map((s) => <MenuItem key={s.start.toISOString()} value={s.start.toISOString()}>{formatLocalDateTime(s.start, timezone).slice(11)}–{formatLocalDateTime(s.end, timezone).slice(11)}</MenuItem>)}</TextField>
        <TextField select required label="手作項目" value={form.category} onChange={(e) => set({ category: e.target.value, courseId: '' })}>{session.choices.map((c) => <MenuItem key={c.category} value={c.category}>{c.category}</MenuItem>)}</TextField>
        {works.length > 0 && <TextField select required label="作品" value={form.courseId} onChange={(e) => set({ courseId: e.target.value })}>{works.map((w) => <MenuItem key={w.id} value={w.id}>{w.name}</MenuItem>)}</TextField>}
      </>}
      <TextField label="姓名" required value={form.name} onChange={(e) => set({ name: e.target.value })} slotProps={{ htmlInput: { maxLength: 100 } }} />
      <TextField label="電話" value={form.phone} onChange={(e) => set({ phone: e.target.value })} helperText="電話與 Email 至少填一項" slotProps={{ htmlInput: { maxLength: 30 } }} />
      <TextField label="Email" type="email" value={form.email} onChange={(e) => set({ email: e.target.value })} helperText="有填會寄確認信給顧客" slotProps={{ htmlInput: { maxLength: 254 } }} />
      <TextField label="LINE 暱稱" value={form.lineName} onChange={(e) => set({ lineName: e.target.value })} slotProps={{ htmlInput: { maxLength: 40 } }} />
      <TextField label="人數" type="number" required value={form.people} onChange={(e) => set({ people: e.target.value })} slotProps={{ htmlInput: { min: 1, max: 200 } }} />
      <TextField label="備註" value={form.note} onChange={(e) => set({ note: e.target.value })} slotProps={{ htmlInput: { maxLength: 900 } }} />
      {session.reserved > 0 && <Typography variant="body2">這場有 {session.reserved} 個「其他管道」保留座位。把這些人加進來後，請編輯場次把保留人數減掉，避免重複計算。</Typography>}
      <FormControlLabel control={<Checkbox checked={form.allowOverbook} onChange={(e) => set({ allowOverbook: e.target.checked })} />} label="允許超過名額" />
    </FormDialog>
  );
}
