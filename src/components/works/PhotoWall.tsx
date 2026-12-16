'use client';

import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import Dialog from '@mui/material/Dialog';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import Tag from '../classes/Tag';

type Photo = { url: string; tags: string[] };
type Group = { name: string; tags: string[] };

/** Photo wall with one filter row per tag group; photos match every chosen tag. */
export default function PhotoWall({ photos, groups, initialTag }: { photos: Photo[]; groups: Group[]; initialTag?: string }) {
  // Only offer tags some photo has.
  const rows = groups.map((g) => ({ ...g, tags: g.tags.filter((t) => photos.some((p) => p.tags.includes(t))) })).filter((g) => g.tags.length);
  const [picked, setPicked] = useState<Record<string, string>>(() => {
    const group = rows.find((g) => g.tags.includes(initialTag ?? ''));
    return group ? { [group.name]: initialTag! } : {};
  });
  const [open, setOpen] = useState<number>();
  const shown = photos.filter((p) => Object.values(picked).every((t) => !t || p.tags.includes(t)));
  const current = open === undefined ? undefined : shown[open];
  const alt = (p: Photo) => `手作作品：${p.tags.join('、')}`;

  return (
    <Box>
      {rows.map((g) => (
        <Box key={g.name} role="group" aria-label={g.name} sx={{ display: 'flex', flexWrap: 'wrap', gap: '8px', mb: 2 }}>
          {['', ...g.tags].map((t) => (
            <ButtonBase key={t} aria-pressed={(picked[g.name] ?? '') === t} onClick={() => setPicked({ ...picked, [g.name]: t })} sx={{ minHeight: 44, px: '18px', borderRadius: '99px', border: 1, borderColor: 'sky.line', bgcolor: 'sky.paper', fontSize: 15, '&[aria-pressed="true"]': { bgcolor: 'sky.accent', borderColor: 'sky.accent', color: '#fff' } }}>{t || `全部${g.name}`}</ButtonBase>
          ))}
        </Box>
      ))}
      <Typography role="status" sx={{ my: 2, color: 'sky.muted' }}>{shown.length ? `共 ${shown.length} 張` : '這個組合還沒有照片，換個標籤看看。'}</Typography>
      <Box component="ul" sx={{ m: 0, p: 0, listStyle: 'none', display: 'grid', gridTemplateColumns: { xs: 'repeat(2, minmax(0,1fr))', sm: 'repeat(3, minmax(0,1fr))', md: 'repeat(4, minmax(0,1fr))' }, gap: { xs: '10px', sm: '16px' } }}>
        {shown.map((p, i) => (
          <li key={p.url}>
            <ButtonBase onClick={() => setOpen(i)} aria-label={`放大${alt(p)}`} sx={{ width: '100%', borderRadius: '12px', overflow: 'hidden', '&.Mui-focusVisible': { outline: '3px solid', outlineColor: 'sky.accent' } }}>
              <Box component="img" src={p.url} alt="" loading={i < 8 ? 'eager' : 'lazy'} sx={{ width: '100%', aspectRatio: '4 / 5', objectFit: 'cover', display: 'block' }} />
            </ButtonBase>
          </li>
        ))}
      </Box>
      <Dialog open={!!current} onClose={() => setOpen(undefined)} maxWidth="md" slotProps={{ paper: { 'aria-label': '照片' } }}>
        {current && <Box sx={{ position: 'relative', bgcolor: 'sky.paper' }}>
          <ButtonBase aria-label="關閉" autoFocus onClick={() => setOpen(undefined)} sx={{ position: 'absolute', right: 8, top: 8, width: 44, height: 44, borderRadius: '50%', bgcolor: 'rgba(255,252,248,.92)', fontSize: 24 }}>×</ButtonBase>
          <Box component="img" src={current.url} alt={alt(current)} sx={{ display: 'block', maxWidth: '100%', maxHeight: '76vh', mx: 'auto' }} />
          <Box sx={{ p: 2, display: 'flex', flexWrap: 'wrap', gap: 1 }}>{current.tags.map((t) => <Tag key={t}>{t}</Tag>)}</Box>
        </Box>}
      </Dialog>
    </Box>
  );
}
