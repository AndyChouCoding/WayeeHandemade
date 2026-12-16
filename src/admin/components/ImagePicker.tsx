import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import { useState } from 'react';
import { api, type AssetUrl } from '../api';
import ErrorText from './ErrorText';

type Props = { label: string; images: AssetUrl[]; max?: number; disabled?: boolean; onChange: (images: AssetUrl[]) => void };

/** Ordered content images: upload (several at once), move forward, remove. */
export default function ImagePicker({ label, images, max = 1, disabled, onChange }: Props) {
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<unknown>(null);
  async function add(files: File[]) {
    setUploading(true); setError(null);
    const next = max === 1 ? [] : [...images];
    try {
      for (const file of files.slice(0, max - next.length)) next.push(await api.uploadContentImage(file));
    } catch (err) { setError(err); } finally {
      if (next.length) onChange(next);
      setUploading(false);
    }
  }
  return (
    <Box role="group" aria-label={label}>
      <Box sx={{ fontSize: 14, color: 'sky.muted', mb: 1 }}>{label}</Box>
      <ErrorText error={error} />
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.5 }}>
        {images.map((image, i) => (
          <Box key={image.id}>
            <Box component="img" src={image.url} alt={`${label} ${i + 1}`} loading="lazy" sx={{ width: 96, height: 96, objectFit: 'cover', display: 'block', border: 1, borderColor: 'sky.line' }} />
            {!disabled && <Box sx={{ display: 'flex' }}>
              {max > 1 && <Button size="small" disabled={i === 0} aria-label={`${label} ${i + 1} 前移`} sx={{ minWidth: 0 }} onClick={() => { const next = [...images]; [next[i - 1], next[i]] = [next[i]!, next[i - 1]!]; onChange(next); }}>前移</Button>}
              <Button size="small" color="error" aria-label={`移除${label} ${i + 1}`} sx={{ minWidth: 0 }} onClick={() => onChange(images.filter((x) => x.id !== image.id))}>移除</Button>
            </Box>}
          </Box>
        ))}
      </Box>
      {!disabled && (max === 1 || images.length < max) && (
        <Button component="label" disabled={uploading}>{uploading ? '上傳中…' : max === 1 && images.length ? '更換圖片' : '上傳圖片'}
          <input hidden type="file" multiple={max > 1} accept="image/png,image/jpeg,image/webp" onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ''; if (files.length) void add(files); }} />
        </Button>
      )}
    </Box>
  );
}
