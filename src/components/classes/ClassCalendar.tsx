'use client';

import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import Link from '@mui/material/Link';
import Typography from '@mui/material/Typography';
import useMediaQuery from '@mui/material/useMediaQuery';
import { useState } from 'react';
import { bookingRequest } from '@/lib/booking';
import { addMonths, monthGrid, seatsText, weekdayName } from '@/lib/classes';
import type { Schedule } from '@/lib/site-server';
import type { PublicSession } from '@/server/sessions';
import { fonts } from '@/theme/tokens';
import SessionDialog from './SessionDialog';

const round = { width: 44, height: 44, borderRadius: '50%', border: 1, borderColor: 'sky.ink', fontSize: 22, '&.Mui-disabled': { opacity: 0.3 }, '&:hover': { bgcolor: 'sky.ink', color: 'sky.bg' } } as const;

function Event({ session: s, past, compact, onOpen }: { session: PublicSession; past: boolean; compact?: boolean; onOpen: () => void }) {
  const time = `${s.startTime}${s.endTime ? `–${s.endTime}` : ''}`;
  if (s.kind === 'market' || past) {
    return <Box sx={{ px: '8px', py: '6px', fontSize: compact ? 13 : 15, lineHeight: 1.5, color: 'sky.muted' }}>{s.kind === 'market' ? <>市集擺攤｜{s.name}</> : <>{time}　{s.name}</>}</Box>;
  }
  const open = s.state === 'open';
  return (
    <ButtonBase
      onClick={onOpen} aria-haspopup="dialog"
      sx={{
        width: '100%', justifyContent: 'flex-start', textAlign: 'left', borderRadius: '8px', px: compact ? '8px' : '14px', py: compact ? '6px' : '12px', minHeight: 44, lineHeight: 1.45, fontSize: compact ? 13 : 16,
        display: 'grid', gridTemplateColumns: compact ? 'minmax(0,1fr)' : { xs: 'minmax(0,1fr) auto', sm: '120px minmax(0,1fr) auto' }, gap: compact ? 0 : '2px 14px', alignItems: 'center',
        bgcolor: compact ? (s.featured ? 'sky.blush' : 'transparent') : 'sky.paper', border: 1, borderColor: compact ? 'transparent' : 'sky.line', ...(s.featured && !compact && { boxShadow: 'inset 5px 0 0 #A8454B' }),
        '&:hover': { borderColor: 'sky.accent' },
      }}
    >
      <Box component="span" sx={{ color: 'sky.muted', fontSize: compact ? 12 : 14, gridColumn: compact ? undefined : { xs: '1 / -1', sm: 'auto' } }}>{time}</Box>
      <Box component="span" sx={{ fontWeight: 500, overflowWrap: 'anywhere' }}>{s.name}{s.featured && <Box component="span" sx={{ ml: compact ? '4px' : '8px', px: '8px', py: '1px', borderRadius: '99px', bgcolor: 'sky.accent', color: '#fff', fontSize: 12, fontWeight: 400, whiteSpace: 'nowrap' }}>主打</Box>}</Box>
      <Box component="span" sx={{ fontSize: compact ? 12 : 14, whiteSpace: 'nowrap', color: open ? 'sky.accent' : 'sky.muted', fontWeight: open ? 500 : 400 }}>{seatsText(s)}</Box>
    </ButtonBase>
  );
}

/** The class schedule: a month grid on wide screens, a list of coming classes on phones (or the grid, by choice). */
export default function ClassCalendar({ schedule, line }: { schedule: Schedule; line: string }) {
  const { today } = schedule;
  const [sessions, setSessions] = useState(schedule.sessions);
  const thisMonth = today.slice(0, 7);
  const last = sessions.reduce((m, s) => (s.date.slice(0, 7) > m ? s.date.slice(0, 7) : m), thisMonth);
  // At the end of a month with nothing left, start at the next class instead of an empty page.
  const next = sessions.find((s) => s.date >= today && s.state !== 'closed')?.date.slice(0, 7);
  const [month, setMonth] = useState(next ?? thisMonth);
  // Until someone chooses, CSS decides (grid when wide, list on phones), so the first paint is right.
  const wide = useMediaQuery('(min-width: 1001px)');
  const [choice, setChoice] = useState<'grid' | 'list'>();
  const grid = choice ? choice === 'grid' : wide;
  const shownIf = (view: 'grid' | 'list') => (choice ? (choice === view ? undefined : 'none') : view === 'grid' ? { xs: 'none', md: 'block' } : { md: 'none' });
  const [showPast, setShowPast] = useState(false);
  const [selected, setSelected] = useState<string>();
  const inMonth = sessions.filter((s) => s.date.startsWith(month));
  const isPast = (s: PublicSession) => s.date < today || (s.state === 'closed' && s.kind !== 'market');
  const pastCount = inMonth.filter(isPast).length;
  const listed = inMonth.filter((s) => showPast || !isPast(s));
  const days = [...new Set(listed.map((s) => s.date))];

  async function refresh() {
    try { setSessions(await bookingRequest<PublicSession[]>(`sessions?from=${thisMonth}-01&to=${addMonths(last, 1)}-01`)); } catch { /* The booking answer already told the customer what happened. */ }
  }

  return (
    <Box>
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px', mb: 2 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <ButtonBase aria-label="上個月" disabled={month <= thisMonth} onClick={() => setMonth(addMonths(month, -1))} sx={round}>‹</ButtonBase>
          <Box component="strong" aria-live="polite" sx={{ fontFamily: fonts.serif, fontSize: 20, minWidth: '7.2em', textAlign: 'center' }}>{Number(month.slice(0, 4))} 年 {Number(month.slice(5))} 月</Box>
          <ButtonBase aria-label="下個月" disabled={month >= last} onClick={() => setMonth(addMonths(month, 1))} sx={round}>›</ButtonBase>
        </Box>
        <Box role="group" aria-label="課表顯示方式" sx={{ display: 'flex', border: 1, borderColor: 'sky.line', borderRadius: '99px', overflow: 'hidden', bgcolor: 'sky.paper' }}>
          {[['清單', false], ['月曆', true]].map(([label, value]) => (
            <ButtonBase key={String(label)} aria-pressed={grid === value} onClick={() => setChoice(value ? 'grid' : 'list')} sx={{ minHeight: 44, px: '20px', fontSize: 15, '&[aria-pressed="true"]': { bgcolor: 'sky.accent', color: '#fff' } }}>{label}</ButtonBase>
          ))}
        </Box>
      </Box>

      {!inMonth.length && <Typography role="status" sx={{ py: 2, textAlign: 'center' }}>這個月的課表還沒公布。想上的課，歡迎用 <Link href={line} component="a" target="_blank" rel="noopener noreferrer" sx={{ textDecoration: 'underline' }}>LINE</Link> 告訴我們。</Typography>}

      {choice !== 'list' && (
        <Box role="region" aria-label="月曆" tabIndex={0} sx={{ display: shownIf('grid'), overflowX: 'auto', borderRadius: '14px', border: 1, borderColor: 'sky.line', bgcolor: 'sky.paper' }}>
          <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0,1fr))', minWidth: 820 }}>
            {[...'日一二三四五六'].map((d) => <Box key={d} sx={{ textAlign: 'center', py: 1, fontSize: 14, color: 'sky.muted', borderBottom: 1, borderColor: 'sky.line' }}>{d}</Box>)}
            {monthGrid(month).map((date, i) => (
              <Box key={date ?? `x${i}`} sx={{ minHeight: 112, p: '6px', borderBottom: 1, borderRight: 1, borderColor: 'sky.line', bgcolor: date ? undefined : 'sky.bg' }}>
                {date && <>
                  <Box component="span" aria-current={date === today ? 'date' : undefined} sx={{ display: 'inline-grid', placeItems: 'center', width: 28, height: 28, fontSize: 14, borderRadius: '50%', ...(date === today && { bgcolor: 'sky.accent', color: '#fff' }) }}>{Number(date.slice(8))}</Box>
                  {inMonth.filter((s) => s.date === date).map((s) => <Event key={s.id} compact session={s} past={isPast(s)} onOpen={() => setSelected(s.id)} />)}
                </>}
              </Box>
            ))}
          </Box>
        </Box>
      )}
      {choice !== 'grid' && <Box sx={{ display: shownIf('list') }}>
        <Box component="ul" sx={{ m: 0, p: 0, listStyle: 'none', display: 'grid', gap: '14px' }}>
          {days.map((date) => (
            <Box component="li" key={date} sx={{ display: 'grid', gridTemplateColumns: { xs: '48px minmax(0,1fr)', sm: '72px minmax(0,1fr)' }, gap: { xs: '10px', sm: '20px' } }}>
              <Box sx={{ textAlign: 'center', pt: '8px', color: date === today ? 'sky.accent' : undefined }}>
                <Box sx={{ fontFamily: fonts.serif, fontSize: 26, fontWeight: 600, lineHeight: 1.1 }}>{Number(date.slice(8))}</Box>
                <Box sx={{ fontSize: 13 }}>{date === today ? '今天' : `週${weekdayName(date)}`}</Box>
              </Box>
              <Box sx={{ display: 'grid', gap: '8px' }}>{listed.filter((s) => s.date === date).map((s) => <Event key={s.id} session={s} past={isPast(s)} onOpen={() => setSelected(s.id)} />)}</Box>
            </Box>
          ))}
          {!days.length && inMonth.length > 0 && <Typography component="li" sx={{ py: 3, textAlign: 'center' }}>這個月的課程都結束了，看看下個月吧。</Typography>}
        </Box>
        {pastCount > 0 && <ButtonBase onClick={() => setShowPast((v) => !v)} aria-expanded={showPast} sx={{ mt: 2, minHeight: 44, fontSize: 15, textDecoration: 'underline', color: 'sky.muted' }}>{showPast ? '收起已結束的課程' : `顯示已結束的 ${pastCount} 堂課`}</ButtonBase>}
      </Box>}

      <SessionDialog key={selected} session={sessions.find((s) => s.id === selected)} cancelCutoffMinutes={schedule.cancelCutoffMinutes} line={line} onClose={() => setSelected(undefined)} onChanged={() => void refresh()} />
    </Box>
  );
}
