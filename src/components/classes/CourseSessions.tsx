'use client';

import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { bookingRequest } from '@/lib/booking';
import { seatsText, sessionWhen } from '@/lib/classes';
import type { PublicSession } from '@/server/sessions';
import LineButton from '../LineButton';
import SessionDialog from './SessionDialog';

/** The sessions a course can be booked in, each with its own booking button. */
export default function CourseSessions({ sessions: initial, today, slug, cancelCutoffMinutes, line }: { sessions: PublicSession[]; today: string; slug: string; cancelCutoffMinutes: number; line: string }) {
  const [sessions, setSessions] = useState(initial);
  const [selected, setSelected] = useState<string>();
  async function refresh() {
    try {
      const fresh = await bookingRequest<PublicSession[]>(`sessions?from=${today}&to=${initial.at(-1)!.date}`);
      setSessions((old) => old.map((s) => fresh.find((f) => f.id === s.id) ?? s));
    } catch { /* Keep showing what we had; booking checks the seats again. */ }
  }
  return (
    <Box>
      <Typography component="h2" sx={{ fontWeight: 500, mb: 1.5 }}>可預約的場次</Typography>
      <Box component="ul" sx={{ m: 0, p: 0, listStyle: 'none', display: 'grid', gap: '10px' }}>
        {sessions.map((s) => (
          <Box component="li" key={s.id} sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 2, p: '10px 12px 10px 16px', borderRadius: '12px', bgcolor: 'sky.paper', border: 1, borderColor: 'sky.line' }}>
            <Box><Box sx={{ fontWeight: 500 }}>{sessionWhen(s)}</Box><Box sx={{ fontSize: 14, color: 'sky.muted' }}>{s.kind === 'open' && `${s.name}．`}{seatsText(s)}</Box></Box>
            <LineButton solid={s.state === 'open'} onClick={() => setSelected(s.id)} aria-label={`${s.state === 'full' ? '候補' : '預約'} ${sessionWhen(s)}`} sx={{ minHeight: 44, px: '20px', flexShrink: 0 }}>{s.state === 'full' ? '候補' : '預約'}</LineButton>
          </Box>
        ))}
      </Box>
      <SessionDialog key={selected} session={sessions.find((s) => s.id === selected)} courseSlug={slug} cancelCutoffMinutes={cancelCutoffMinutes} line={line} onClose={() => setSelected(undefined)} onChanged={() => void refresh()} />
    </Box>
  );
}
