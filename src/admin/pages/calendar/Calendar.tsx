import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import FormControlLabel from '@mui/material/FormControlLabel';
import MenuItem from '@mui/material/MenuItem';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Typography from '@mui/material/Typography';
import { addDays, formatMinutesOfDay, fromZoned, toZoned, weekdayOf, type LocalDate } from '@/shared';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, type Booking, type Member, type Service, type Staff } from '../../api';
import ErrorText from '../../components/ErrorText';
import LineButton from '../../components/LineButton';
import SectionHeading from '../../components/SectionHeading';
import { WEEKDAY_LABELS } from '../../labels';
import { useSession } from '../../session';
import BookingDetail from './BookingDetail';
import CalendarGrid, { clip, type Column, type Target } from './CalendarGrid';
import NewBookingDialog from './NewBookingDialog';

type View = 'day' | 'week';

/** Monday of the week a date is in. */
const mondayOf = (date: LocalDate) => addDays(date, -((weekdayOf(date) + 6) % 7));
const localStart = (t: Target) => `${t.date}T${formatMinutesOfDay(t.minutes)}`;
const DEFAULT_HOURS = { from: 9 * 60, to: 18 * 60 };

/** Booking calendar in the tenant time zone: a day by staff member, or a week of one person. */
export default function Calendar() {
  const { can } = useSession();
  const editable = can('booking:write');
  const [timezone, setTimezone] = useState<string | null>(null);
  const [staff, setStaff] = useState<Staff[]>([]);
  const [services, setServices] = useState<Service[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [view, setView] = useState<View>('day');
  const [date, setDate] = useState<LocalDate | null>(null);
  const [weekStaffId, setWeekStaffId] = useState('');
  const [showCancelled, setShowCancelled] = useState(false);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [working, setWorking] = useState(new Map<string, { start: string; end: string }[]>());
  const [error, setError] = useState<unknown>(null);
  const [creating, setCreating] = useState<{ staffId: string; start: string } | null>(null);
  const [opened, setOpened] = useState<string | null>(null);
  const requestId = useRef(0);

  useEffect(() => {
    Promise.all([api.settings(), api.staff(), api.services(), can('member:read') ? api.members() : Promise.resolve([])])
      .then(([settings, s, sv, m]) => {
        setTimezone(settings.timezone);
        // Only the initial day: a date picked meanwhile (or a second StrictMode load) must not be reset.
        setDate((current) => current ?? toZoned(new Date(), settings.timezone).date);
        setStaff(s);
        setServices(sv);
        setMembers(m);
        setWeekStaffId(s.find((p) => p.active)?.id ?? '');
      })
      .catch(setError);
  }, [can]);

  const active = useMemo(() => staff.filter((s) => s.active), [staff]);
  const range = date ? (view === 'day' ? { from: date, to: date } : { from: mondayOf(date), to: addDays(mondayOf(date), 6) }) : null;
  const from = range?.from;
  const to = range?.to;

  const load = useCallback(async () => {
    if (!from || !to) return;
    const id = ++requestId.current;
    const staffId = view === 'week' ? weekStaffId || undefined : undefined;
    try {
      const [b, w] = await Promise.all([api.bookings(from, to, staffId), api.workingTime(from, to, staffId)]);
      if (id !== requestId.current) return;
      setBookings(b);
      setWorking(new Map(w.staff.map((s) => [s.staffId, s.spans])));
    } catch (err) {
      if (id === requestId.current) setError(err);
    }
  }, [from, to, view, weekStaffId]);
  const latestLoad = useRef(load);
  latestLoad.current = load;
  useEffect(() => {
    void load();
    return () => { requestId.current++; };
  }, [load]);

  if (!timezone || !date || !range) {
    return (
      <>
        <SectionHeading index="CALENDAR" title="預約行事曆" />
        <ErrorText error={error} />
      </>
    );
  }

  const columns: Column[] =
    view === 'day'
      ? active.map((s) => ({ key: s.id, date, staffId: s.id, label: s.displayName }))
      : Array.from({ length: 7 }, (_, i) => {
          const d = addDays(range.from, i);
          return { key: d, date: d, staffId: weekStaffId, label: `${d.slice(5).replace('-', '/')}（${WEEKDAY_LABELS[weekdayOf(d)]!.slice(1)}）` };
        });
  const visible = bookings.filter((b) => showCancelled || b.status !== 'cancelled');

  // Show the hours anyone works or has bookings, in whole hours; 09:00–18:00 when the range is empty.
  const minutes = columns.flatMap((c) => [
    ...(working.get(c.staffId) ?? []).map((w) => clip(w.start, w.end, c.date, timezone)),
    ...visible.filter((b) => b.staffId === c.staffId).map((b) => clip(b.start, b.end, c.date, timezone)),
  ]);
  const spans = minutes.filter((m) => m !== null);
  const hours = spans.length
    ? { from: Math.floor(Math.min(...spans.map((s) => s.from)) / 60) * 60, to: Math.ceil(Math.max(...spans.map((s) => s.to)) / 60) * 60 }
    : DEFAULT_HOURS;

  async function move(booking: Booking, target: Target) {
    setError(null);
    // Optimistic: draw it at the new place right away; the API decides.
    const shift = fromZoned(target.date, target.minutes, timezone!).getTime() - new Date(booking.start).getTime();
    const moved = (iso: string) => new Date(new Date(iso).getTime() + shift).toISOString();
    setBookings((all) =>
      all.map((b) =>
        b.id === booking.id
          ? { ...b, staffId: target.staffId, start: moved(b.start), end: moved(b.end), blockedStart: moved(b.blockedStart), blockedEnd: moved(b.blockedEnd), startLocal: localStart(target) }
          : b,
      ),
    );
    try {
      await api.rescheduleBooking(booking.id, { start: localStart(target), ...(target.staffId !== booking.staffId && { staffId: target.staffId }) });
    } catch (err) {
      setError(err);
    }
    await latestLoad.current();
  }

  const step = (days: number) => setDate(addDays(date, view === 'day' ? days : days * 7));
  const title =
    view === 'day' ? `${date}（${WEEKDAY_LABELS[weekdayOf(date)]}）` : `${range.from} – ${range.to.slice(5)}`;

  return (
    <>
      <SectionHeading
        index="CALENDAR"
        title="預約行事曆"
        action={editable && active.length > 0 && <LineButton onClick={() => setCreating({ staffId: view === 'week' ? weekStaffId : active[0]!.id, start: `${date}T10:00` })}>新增預約</LineButton>}
      />
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap', mb: 2 }}>
        <Button onClick={() => step(-1)} aria-label="上一段">
          ‹
        </Button>
        <Button onClick={() => setDate(toZoned(new Date(), timezone).date)}>今天</Button>
        <Button onClick={() => step(1)} aria-label="下一段">
          ›
        </Button>
        <TextField type="date" size="small" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} slotProps={{ htmlInput: { 'aria-label': '日期' } }} />
        <Typography sx={{ letterSpacing: '.1em', mr: 'auto' }}>{title}</Typography>
        <ToggleButtonGroup size="small" exclusive value={view} onChange={(_, v: View | null) => v && setView(v)}>
          <ToggleButton value="day">日</ToggleButton>
          <ToggleButton value="week">週</ToggleButton>
        </ToggleButtonGroup>
        {view === 'week' && (
          <TextField select size="small" label="員工" value={weekStaffId} onChange={(e) => setWeekStaffId(e.target.value)} sx={{ minWidth: 120 }}>
            {active.map((s) => (
              <MenuItem key={s.id} value={s.id}>
                {s.displayName}
              </MenuItem>
            ))}
          </TextField>
        )}
        <FormControlLabel control={<Switch size="small" checked={showCancelled} onChange={(e) => setShowCancelled(e.target.checked)} />} label="顯示已取消" />
      </Box>
      <ErrorText error={error} />

      {active.length === 0 ? (
        <Typography sx={{ color: 'sky.muted' }}>尚未建立接受預約的員工，請先到「員工」頁新增。</Typography>
      ) : (
        <CalendarGrid
          columns={columns}
          timezone={timezone}
          fromMinute={hours.from}
          toMinute={hours.to}
          bookings={visible}
          working={working}
          editable={editable}
          onMove={(b, t) => void move(b, t)}
          onOpen={(b) => setOpened(b.id)}
          onCreate={(t) => setCreating({ staffId: t.staffId, start: localStart(t) })}
        />
      )}
      <Typography sx={{ mt: 2, fontSize: 13, color: 'sky.muted' }}>
        時間以商家時區（{timezone}）顯示；灰色為非上班時間。{editable && '拖曳預約可改期（日檢視可拖到其他員工），點空白處新增預約。'}
      </Typography>

      {creating && (
        <NewBookingDialog
          staff={active}
          services={services}
          initial={creating}
          onClose={() => setCreating(null)}
          onCreated={() => {
            setCreating(null);
            void load();
          }}
        />
      )}
      {opened && <BookingDetail id={opened} staff={staff} members={members} editable={editable} onClose={() => setOpened(null)} onChanged={() => void load()} />}
    </>
  );
}
