import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import FormControlLabel from '@mui/material/FormControlLabel';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { classPriceLabel } from '@/shared';
import { useEffect, useState } from 'react';
import { api, type AssetUrl, type Course, type CourseInput } from '../api';
import { useConfirm } from '../components/ConfirmDialog';
import ErrorText from '../components/ErrorText';
import FormDialog from '../components/FormDialog';
import ImagePicker from '../components/ImagePicker';
import LineButton from '../components/LineButton';
import SectionHeading from '../components/SectionHeading';
import { useSession } from '../session';

const EMPTY: CourseInput = { slug: '', name: '', note: '', tags: [], description: '', duration: '', technique: '', audience: '', groupSize: '', priceAmount: null, priceText: '', imageIds: [], wish: false, published: false };
/** A price field takes a plain number (NT$ per person) or any wording such as 依作品而定. */
export const readPrice = (text: string) => (/^\d{1,8}$/.test(text.trim()) ? { priceAmount: Number(text.trim()), priceText: '' } : { priceAmount: null, priceText: text.trim() });
export const splitTags = (text: string) => [...new Set(text.split(/[,，、]/).map((t) => t.trim()).filter(Boolean))];

/** Courses and requested classes shown on the website. */
export default function Courses() {
  const { can } = useSession();
  const editable = can('content:publish');
  const [items, setItems] = useState<Course[]>();
  const [error, setError] = useState<unknown>(null);
  const [editing, setEditing] = useState<Course | 'new' | null>(null);
  const [confirm, confirmDialog] = useConfirm();
  useEffect(() => { api.courses().then(setItems).catch(setError); }, []);

  async function move(index: number) {
    const ids = items!.map((c) => c.id);
    [ids[index - 1], ids[index]] = [ids[index]!, ids[index - 1]!];
    setError(null);
    await api.reorderCourses(ids).then(setItems).catch(setError);
  }
  async function remove(course: Course) {
    if (!(await confirm({ title: '確定要刪除？', message: course.name, confirmLabel: '刪除', danger: true }))) return;
    setError(null);
    try { await api.deleteCourse(course.id); setItems(await api.courses()); } catch (err) { setError(err); }
  }

  return <>
    <SectionHeading index="COURSES" title="課程" action={editable && <LineButton onClick={() => setEditing('new')}>新增課程</LineButton>} />
    <ErrorText error={error} />
    {!items && !error && <CircularProgress aria-label="載入課程" />}
    {items?.length === 0 && <Typography role="status">目前沒有課程。</Typography>}
    {items?.map((c, i) => (
      <Box key={c.id} sx={{ borderTop: 1, borderColor: 'sky.line', py: 2, display: 'flex', gap: 2, flexWrap: 'wrap', alignItems: 'center' }}>
        {c.images[0] && <Box component="img" src={c.images[0].url} alt="" loading="lazy" sx={{ width: 64, height: 64, objectFit: 'cover' }} />}
        <Box sx={{ flex: 1, minWidth: 180 }}><Typography>{c.name}</Typography><Typography variant="body2">{[c.published ? '已上架' : '未上架', c.wish && '許願課程', classPriceLabel(c)].filter(Boolean).join('・')}</Typography></Box>
        {editable && <Button size="small" disabled={i === 0} aria-label={`${c.name} 上移`} onClick={() => void move(i)}>上移</Button>}
        <Button size="small" aria-label={`${editable ? '編輯' : '查看'} ${c.name}`} onClick={() => setEditing(c)}>{editable ? '編輯' : '查看'}</Button>
        {editable && <Button size="small" color="error" aria-label={`刪除 ${c.name}`} onClick={() => void remove(c)}>刪除</Button>}
      </Box>
    ))}
    {editing && <CourseDialog course={editing === 'new' ? undefined : editing} editable={editable} onClose={() => setEditing(null)} onSave={async (input) => { await api.saveCourse(input, editing === 'new' ? undefined : editing.id); setItems(await api.courses()); setEditing(null); }} />}
    {confirmDialog}
  </>;
}

function CourseDialog({ course, editable, onClose, onSave }: { course?: Course; editable: boolean; onClose: () => void; onSave: (input: CourseInput) => Promise<void> }) {
  const [form, setForm] = useState<CourseInput>(() => (course ? (Object.fromEntries(Object.keys(EMPTY).map((k) => [k, course[k as keyof CourseInput]])) as unknown as CourseInput) : EMPTY));
  const [tags, setTags] = useState(form.tags.join('、'));
  const [price, setPrice] = useState(form.priceAmount === null ? form.priceText : String(form.priceAmount));
  const [images, setImages] = useState<AssetUrl[]>(course?.images ?? []);
  const text = (key: 'name' | 'slug' | 'note' | 'description' | 'duration' | 'technique' | 'audience' | 'groupSize', label: string, max: number, helperText?: string) => (
    <TextField label={label} value={form[key]} required={key === 'name' || key === 'slug'} disabled={!editable} helperText={helperText} multiline={key === 'description'} minRows={key === 'description' ? 5 : undefined}
      onChange={(e) => setForm({ ...form, [key]: e.target.value })} slotProps={{ htmlInput: { maxLength: max, ...(key === 'slug' && { pattern: '[a-z0-9]+(-[a-z0-9]+)*' }) } }} />
  );
  return (
    <FormDialog title={course ? '編輯課程' : '新增課程'} maxWidth="sm" disabled={!editable} onClose={onClose} onSubmit={() => onSave({ ...form, ...readPrice(price), tags: splitTags(tags), imageIds: images.map((i) => i.id) })}>
      {text('name', '課程名稱', 100)}
      {text('slug', '網址名稱', 100, '小寫英文、數字與連字號，例如 christmas-tree-keyring')}
      {text('note', '一句話介紹', 200)}
      <TextField label="標籤" value={tags} disabled={!editable} onChange={(e) => setTags(e.target.value)} helperText="用頓號分隔，例如：鉤針編織、新手友善" />
      <TextField label="費用（每人）" value={price} disabled={!editable} onChange={(e) => setPrice(e.target.value)} helperText="只填數字會顯示 NT$ 並計算總額；也可填文字，例如：依作品而定" slotProps={{ htmlInput: { maxLength: 100 } }} />
      {text('description', '課程說明', 5000, '空一行分段；可用 **粗體**')}
      {text('duration', '耗時', 100)}{text('technique', '技法', 200)}{text('audience', '對象', 200)}{text('groupSize', '成團人數', 100)}
      <ImagePicker label="課程照片" images={images} max={12} disabled={!editable} onChange={setImages} />
      <FormControlLabel control={<Switch checked={form.wish} disabled={!editable} onChange={(e) => setForm({ ...form, wish: e.target.checked })} />} label="列在首頁「許願課程」" />
      <FormControlLabel control={<Switch checked={form.published} disabled={!editable} onChange={(e) => setForm({ ...form, published: e.target.checked })} />} label="上架（顯示在網站）" />
    </FormDialog>
  );
}
