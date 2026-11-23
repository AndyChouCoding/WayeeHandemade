'use client';

import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { site } from '@/data/site';
import LineButton from '../LineButton';

export default function AddToBag({ productName }: { productName: string }) {
  const [copied, setCopied] = useState(false);
  const [manualText, setManualText] = useState('');

  async function copyInquiry() {
    const text = `您好，我想詢問「${productName}」。\n${window.location.origin}${window.location.pathname}`;
    try {
      await navigator.clipboard.writeText(text);
      setManualText('');
      setCopied(true);
    } catch {
      setCopied(false);
      setManualText(text);
    }
  }

  return <Stack spacing={2}>
    <LineButton onClick={copyInquiry}>複製詢問內容</LineButton>
    {copied && <Typography role="status">已複製商品名稱與網址，可貼到 LINE 對話。</Typography>}
    {manualText && <TextField label="請手動複製詢問內容" multiline value={manualText} slotProps={{ input: { readOnly: true } }} />}
    <LineButton href={site.line}>透過 LINE 詢問這件作品</LineButton>
  </Stack>;
}
