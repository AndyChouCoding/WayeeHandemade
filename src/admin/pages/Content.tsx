import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useEffect, useState } from 'react';
import { api, type AssetUrl, type ContentEntry, type ContentInput, type ContentKind } from '../api';
import ErrorText from '../components/ErrorText';
import FormDialog from '../components/FormDialog';
import LineButton from '../components/LineButton';
import SectionHeading from '../components/SectionHeading';
import { useSession } from '../session';

const labels = { draft: '草稿', published: '已發布', archived: '已封存' };
const empty: ContentInput = { title: '', slug: '', category: '', excerpt: '', body: '', imageIds: [], priceAmount: 0, currency: 'TWD', material: '', dimensions: '', productionTime: '' };
export default function ContentPage({ kind }: { kind: ContentKind }) {
  const { can } = useSession();
  const [items, setItems] = useState<ContentEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [editing, setEditing] = useState<ContentEntry | 'new' | null>(null);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState('all');
  const load = async () => { setItems(await api.content(kind)); };
  useEffect(() => {
    let active = true;
    api.content(kind).then((data) => { if (active) setItems(data); }).catch((e) => { if (active) setError(e); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [kind]);
  const changeStatus = async (item: ContentEntry, status: ContentEntry['status']) => {
    setBusy(true); setError(null);
    try { await api.contentStatus(kind, item.id, status); await load(); } catch (e) { setError(e); } finally { setBusy(false); }
  };
  return <>
    <SectionHeading index={kind === 'posts' ? 'JOURNAL' : 'PRODUCTS'} title={kind === 'posts' ? '文章管理' : '商品管理'} action={can('content:write') && <LineButton onClick={() => setEditing('new')}>新增{kind === 'posts' ? '文章' : '商品'}</LineButton>} />
    <ErrorText error={error} />
    {error && <Button onClick={() => { setError(null); void load().catch(setError); }}>重新載入</Button>}
    <TextField select label="狀態篩選" value={filter} onChange={(e) => setFilter(e.target.value)} sx={{ minWidth: 160, mb: 3 }}>
      <MenuItem value="all">全部</MenuItem>{Object.entries(labels).map(([value, label]) => <MenuItem key={value} value={value}>{label}</MenuItem>)}
    </TextField>
    {loading ? <CircularProgress aria-label="載入內容" /> : <Stack>
      {!items.filter((item) => filter === 'all' || item.status === filter).length && <Typography role="status">目前沒有內容。</Typography>}
      {items.filter((item) => filter === 'all' || item.status === filter).map((item) => <Box key={item.id} sx={{ borderTop: 1, borderColor: 'sky.line', py: 3, display: 'flex', gap: 2, flexWrap: 'wrap', alignItems: 'center' }}>
        {item.images[0] && <Box component="img" src={item.images[0].url} alt="" sx={{ width: 64, height: 64, objectFit: 'cover' }} />}
        <Box sx={{ flex: 1, minWidth: 160 }}><Typography>{item.title}</Typography><Typography variant="body2">{item.category} · {labels[item.status]}</Typography></Box>
        <Button onClick={() => setEditing(item)}>{can('content:write') ? '編輯' : '查看'}</Button>
        {can('content:publish') && <>
          {item.status !== 'published' && <Button disabled={busy} onClick={() => void changeStatus(item, 'published')}>{kind === 'products' ? '上架' : '發布'}</Button>}
          {item.status === 'published' && <Button disabled={busy} onClick={() => void changeStatus(item, 'draft')}>下架</Button>}
          {item.status !== 'archived' && <Button disabled={busy} onClick={() => void changeStatus(item, 'archived')}>封存</Button>}
        </>}
      </Box>)}
    </Stack>}
    {editing && <ContentEditor kind={kind} entry={editing === 'new' ? undefined : editing} writable={can('content:write')} onClose={() => setEditing(null)} onSave={async (input) => { await api.saveContent(kind, input, editing === 'new' ? undefined : editing.id); setEditing(null); await load(); }} />}
  </>;
}
function ContentEditor({ kind, entry, writable, onClose, onSave }: { kind: ContentKind; entry?: ContentEntry; writable: boolean; onClose: () => void; onSave: (input: ContentInput) => Promise<void> }) {
  const [form, setForm] = useState<ContentInput>(() => entry ? Object.fromEntries(Object.keys(empty).map((key) => [key, entry[key as keyof ContentInput]])) as unknown as ContentInput : { ...empty });
  const [images, setImages] = useState<AssetUrl[]>(entry?.images ?? []);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [price, setPrice] = useState(String(form.priceAmount / (form.currency === 'USD' ? 100 : 1)));
  const field = (key: 'title' | 'slug' | 'category' | 'excerpt' | 'body' | 'material' | 'dimensions' | 'productionTime', label: string, max: number, multiline = false) => <TextField label={label} required={key === 'title' || key === 'slug'} value={form[key]} disabled={!writable} onChange={(e) => setForm({ ...form, [key]: e.target.value })} multiline={multiline} minRows={multiline ? 3 : undefined} slotProps={{ htmlInput: { maxLength: max, ...(key === 'slug' ? { pattern: '[a-z0-9]+(-[a-z0-9]+)*' } : {}) } }} helperText={key === 'slug' ? '網址名稱：小寫英文字母、數字與連字號' : undefined} />;
  return <FormDialog title={kind === 'posts' ? '文章內容' : '商品內容'} maxWidth="md" submitLabel="儲存草稿" disabled={!writable || uploading} onClose={onClose} onSubmit={async () => {
    const amount = Number(price) * (form.currency === 'USD' ? 100 : 1);
    const rounded = Math.round(amount);
    if (kind === 'products' && (!price.trim() || !Number.isFinite(amount) || amount < 0 || Math.abs(amount - rounded) > 0.000001 || rounded > 2147483647)) throw new Error('請輸入有效價格，新台幣與日圓為整數，美元最多兩位小數。');
    await onSave({ ...form, priceAmount: kind === 'products' ? rounded : 0, imageIds: images.map((image) => image.id) });
  }}>
    {entry?.status === 'published' && <Alert severity="info">儲存後會先下架並回到草稿，由管理員重新發布。</Alert>}
    {field('title', kind === 'posts' ? '文章標題' : '商品名稱', 160)}{field('slug', '網址名稱', 100)}{field('category', '分類', 80)}{field('excerpt', '摘要', 500, true)}
    {field('body', '內容（Markdown）', 50000, true)}
    <Typography variant="body2">可使用 # 標題、- 清單、**粗體** 與 [連結文字](https://...)；HTML 會當作文字顯示。</Typography>
    {kind === 'products' && <>
      <TextField label="價格" required type="number" disabled={!writable} value={price} onChange={(e) => setPrice(e.target.value)} slotProps={{ htmlInput: { min: 0, step: form.currency === 'USD' ? 0.01 : 1 } }} />
      <TextField select label="幣別" disabled={!writable} value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value })}>{['TWD', 'USD', 'JPY'].map((currency) => <MenuItem key={currency} value={currency}>{currency}</MenuItem>)}</TextField>
      {field('material', '材質', 200)}{field('dimensions', '尺寸', 200)}{field('productionTime', '製作期', 200)}
    </>}
    <Typography>圖片（第一張為封面，最多 8 張）</Typography>
    <Stack direction="row" sx={{ gap: 2, flexWrap: 'wrap' }}>{images.map((image, index) => <Box key={image.id}>
      <Box component="img" src={image.url} alt={`圖片 ${index + 1}`} sx={{ width: 100, height: 100, objectFit: 'cover' }} />
      {writable && <Box><Button disabled={uploading || index === 0} aria-label={`圖片 ${index + 1} 前移`} onClick={() => setImages((previous) => { const next = [...previous]; [next[index - 1], next[index]] = [next[index]!, next[index - 1]!]; return next; })}>前移</Button><Button disabled={uploading} aria-label={`移除圖片 ${index + 1}`} onClick={() => setImages(images.filter((i) => i.id !== image.id))}>移除</Button></Box>}
    </Box>)}</Stack>
    {writable && <Button component="label" disabled={uploading || images.length >= 8}>{uploading ? '上傳中…' : '上傳圖片'}<input hidden type="file" accept="image/png,image/jpeg,image/webp" onChange={async (e) => {
      const file = e.target.files?.[0]; e.target.value = ''; if (!file) return;
      setUploading(true); setError(null);
      try { const asset = await api.uploadContentImage(file); setImages((previous) => [...previous, asset]); } catch (err) { setError(err); } finally { setUploading(false); }
    }} /></Button>}
    <ErrorText error={error} />
  </FormDialog>;
}
