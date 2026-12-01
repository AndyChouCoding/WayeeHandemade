import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { formatMinutesOfDay, parseMinutesOfDay } from '@/shared';
import { useEffect, useState } from 'react';
import { api, type Staff, type WorkingHoursEntry } from '../api';
import ErrorText from '../components/ErrorText';
import FormDialog from '../components/FormDialog';
import { WEEK_ORDER, WEEKDAY_LABELS } from '../labels';

type Props = { person: Staff; editable: boolean; timezone: string; onClose: () => void };

/** One person's weekly hours: several intervals per weekday, in the tenant time zone. */
export default function WeeklyHoursDialog({ person, editable, timezone, onClose }: Props) {
  const [hours, setHours] = useState<WorkingHoursEntry[] | null>(null);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    api
      .workingHours(person.id)
      .then((r) => setHours(r.hours))
      .catch(setError);
  }, [person.id]);

  const update = (index: number, changes: Partial<WorkingHoursEntry>) => setHours(hours!.map((h, i) => (i === index ? { ...h, ...changes } : h)));
  const add = (weekday: number) => {
    const last = hours!.filter((h) => h.weekday === weekday).at(-1);
    setHours([...hours!, last ? { weekday, start: last.end, end: addHour(last.end) } : { weekday, start: '10:00', end: '19:00' }]);
  };

  const overlapping = new Set(overlaps(hours ?? []));
  const invalid =
    overlapping.size > 0 ||
    hours?.some((h) => {
      const start = parseMinutesOfDay(h.start);
      const end = parseMinutesOfDay(h.end);
      return start === null || end === null || start >= end;
    });

  return (
    <FormDialog
      title={`${person.displayName}・每週班表`}
      submitLabel="儲存"
      maxWidth="sm"
      disabled={!editable || !hours || invalid}
      onClose={onClose}
      onSubmit={async () => {
        await api.setWorkingHours(person.id, hours!);
        onClose();
      }}
    >
      <ErrorText error={error} />
      <Typography sx={{ fontSize: 13, color: 'sky.muted' }}>時間以商家時區（{timezone}）為準；同一天可以有多個時段，但不能重疊。</Typography>
      {hours &&
        WEEK_ORDER.map((weekday) => {
          const rows = hours.map((h, index) => ({ h, index })).filter(({ h }) => h.weekday === weekday);
          return (
            <Box key={weekday} sx={{ display: 'grid', gridTemplateColumns: '48px 1fr', gap: 1, alignItems: 'start', borderTop: 1, borderColor: 'sky.line', pt: 1.5 }}>
              <Typography sx={{ pt: 1 }}>{WEEKDAY_LABELS[weekday]}</Typography>
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                {rows.length === 0 && <Typography sx={{ pt: 1, color: 'sky.muted', fontSize: 14 }}>休息</Typography>}
                {rows.map(({ h, index }) => (
                  <Box key={index} sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                    <TimeField label={`${WEEKDAY_LABELS[weekday]} 開始`} value={h.start} disabled={!editable} onChange={(start) => update(index, { start })} />
                    <span>–</span>
                    <TimeField
                      label={`${WEEKDAY_LABELS[weekday]} 結束`}
                      value={h.end}
                      disabled={!editable}
                      onChange={(end) => update(index, { end })}
                      error={(parseMinutesOfDay(h.start) ?? 0) >= (parseMinutesOfDay(h.end) ?? 0)}
                    />
                    {overlapping.has(index) && <Typography sx={{ fontSize: 13, color: 'error.main' }}>時段重疊</Typography>}
                    {editable && (
                      <IconButton size="small" aria-label={`刪除${WEEKDAY_LABELS[weekday]}時段`} onClick={() => setHours(hours.filter((_, i) => i !== index))}>
                        ×
                      </IconButton>
                    )}
                  </Box>
                ))}
                {editable && (
                  <Button size="small" sx={{ alignSelf: 'flex-start' }} onClick={() => add(weekday)}>
                    ＋ 新增時段
                  </Button>
                )}
              </Box>
            </Box>
          );
        })}
    </FormDialog>
  );
}

/** Indexes of intervals that overlap another one on the same weekday. */
function overlaps(hours: WorkingHoursEntry[]): number[] {
  const parsed = hours.map((h, index) => ({ index, weekday: h.weekday, start: parseMinutesOfDay(h.start), end: parseMinutesOfDay(h.end) }));
  return parsed
    .filter((a) => parsed.some((b) => b !== a && b.weekday === a.weekday && a.start !== null && a.end !== null && b.start !== null && b.end !== null && a.start < b.end && b.start < a.end))
    .map((a) => a.index);
}

const addHour = (time: string) => formatMinutesOfDay(Math.min((parseMinutesOfDay(time) ?? 1380) + 60, 1440));

/** HH:MM as plain text: <input type="time"> follows the browser locale and cannot show 24:00. */
function TimeField(props: { label: string; value: string; disabled: boolean; error?: boolean; onChange: (value: string) => void }) {
  return (
    <TextField
      size="small"
      value={props.value}
      disabled={props.disabled}
      onChange={(e) => props.onChange(e.target.value)}
      error={props.error || parseMinutesOfDay(props.value) === null}
      placeholder="09:00"
      slotProps={{ htmlInput: { 'aria-label': props.label, inputMode: 'numeric', maxLength: 5 } }}
      sx={{ width: 96 }}
    />
  );
}
