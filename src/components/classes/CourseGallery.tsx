'use client';

import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import { useState } from 'react';
import ContentImage from '../ContentImage';

/** One large photo with thumbnails. */
export default function CourseGallery({ name, images }: { name: string; images: string[] }) {
  const [current, setCurrent] = useState(0);
  return (
    <Box>
      <Box sx={{ borderRadius: '14px', overflow: 'hidden', bgcolor: 'sky.paperDeep' }}><ContentImage url={images[current]} alt={`${name}，第 ${current + 1} 張照片`} /></Box>
      {images.length > 1 && (
        <Box role="group" aria-label="切換照片" sx={{ mt: '12px', display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(64px, 1fr))', gap: '10px' }}>
          {images.map((url, i) => (
            <ButtonBase key={url} aria-label={`第 ${i + 1} 張照片`} aria-current={i === current} onClick={() => setCurrent(i)} sx={{ borderRadius: '10px', overflow: 'hidden', outline: i === current ? '3px solid' : 'none', outlineColor: 'sky.accent', '&.Mui-focusVisible': { outline: '3px solid', outlineColor: 'sky.ink' } }}>
              <ContentImage url={url} alt="" />
            </ButtonBase>
          ))}
        </Box>
      )}
    </Box>
  );
}
