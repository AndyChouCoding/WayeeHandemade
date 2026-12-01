import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import { useEffect, useState } from 'react';
import type { AssetUrl } from '../api';
import ErrorText from './ErrorText';

type Props = {
  label: string;
  load: () => Promise<AssetUrl | null>;
  upload: (file: File) => Promise<AssetUrl>;
  canUpload: boolean;
  onUploaded?: () => void;
};

export default function ImageUpload({ label, load, upload, canUpload, onUploaded }: Props) {
  const [asset, setAsset] = useState<AssetUrl | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    let active = true;
    load().then((result) => { if (active) setAsset(result); }).catch((err) => { if (active) setError(err); });
    return () => { active = false; };
  }, [load]);

  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap' }}>
      {asset?.url && <Box component="img" src={asset.url} alt={label} sx={{ width: 72, height: 72, objectFit: 'cover', borderRadius: 1 }} />}
      {canUpload && (
        <Button component="label" size="small" disabled={busy}>
          {busy ? '上傳中…' : `上傳${label}`}
          <input
            hidden
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={async (event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (!file) return;
              setBusy(true);
              setError(null);
              try { setAsset(await upload(file)); onUploaded?.(); }
              catch (err) { setError(err); }
              finally { setBusy(false); }
            }}
          />
        </Button>
      )}
      {!asset && !canUpload && <Typography sx={{ color: 'sky.muted', fontSize: 13 }}>尚無圖片</Typography>}
      <ErrorText error={error} />
    </Box>
  );
}
