import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import FormControlLabel from '@mui/material/FormControlLabel';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useEffect, useState, type ReactNode } from 'react';
import type { SiteContentValue } from '@/server/site';
import { api, type AssetUrl } from '../api';
import ErrorText from '../components/ErrorText';
import ImagePicker from '../components/ImagePicker';
import LineButton from '../components/LineButton';
import SectionHeading from '../components/SectionHeading';
import { useSession } from '../session';
import { splitTags } from './Courses';

const LINKS = { line: 'LINE 官方帳號', instagram: 'Instagram', facebook: 'Facebook', shop: '線上商城', map: 'Google 地圖' } as const;

const isHttps = (v: string) => v === '' || /^https:\/\/\S+$/.test(v);
const isLink = (v: string) => /^(\/(?![/\\])|#)/.test(v) || isHttps(v);

/** Home page, teachers and photo wall, saved together. */
export default function SitePage() {
  const { can } = useSession();
  const editable = can('content:publish');
  const [value, setValue] = useState<SiteContentValue>();
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [state, setState] = useState<'saved' | 'changed' | 'saving' | 'done'>('saved');
  useEffect(() => { api.site().then((doc) => { setValue(doc.value); setUrls(doc.images); setUpdatedAt(doc.updatedAt); }).catch(setError); }, []);
  useEffect(() => {
    if (state !== 'changed') return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [state]);

  if (!value) return <><SectionHeading index="WEBSITE" title="網站內容" /><ErrorText error={error} />{!error && <CircularProgress aria-label="載入網站內容" />}</>;

  const set = (changes: Partial<SiteContentValue>) => { setValue({ ...value, ...changes }); setState('changed'); };
  const image = (id: string | null): AssetUrl[] => (id && urls[id] ? [{ id, url: urls[id], contentType: '' }] : []);
  const pick = (label: string, id: string | null, onPick: (id: string | null) => void) => (
    <ImagePicker label={label} images={image(id)} disabled={!editable} onChange={([next]) => { if (next) setUrls((u) => ({ ...u, [next.id]: next.url })); onPick(next?.id ?? null); }} />
  );
  async function save() {
    setState('saving'); setError(null);
    try { const doc = await api.saveSite({ value: value!, updatedAt }); setValue(doc.value); setUrls(doc.images); setUpdatedAt(doc.updatedAt); setState('done'); }
    catch (err) { setError(err); setState('changed'); }
  }

  const invalid = value.hero.some((h) => !isLink(h.link)) || value.team.some((t) => !isHttps(t.instagram)) || Object.values(value.links).some((v) => !isHttps(v));

  /** A reorderable list: each entry's fields, and add / move / remove buttons. */
  function list<K extends 'hero' | 'crafts' | 'team' | 'tagGroups'>(key: K, name: string, blank: SiteContentValue[K][number], fields: (item: SiteContentValue[K][number], change: (c: Partial<SiteContentValue[K][number]>) => void) => ReactNode) {
    const items = value![key] as SiteContentValue[K][number][];
    const put = (next: SiteContentValue[K][number][]) => set({ [key]: next } as Partial<SiteContentValue>);
    return <>
      {items.map((item, i) => (
        <Box key={i} role="group" aria-label={`${name} ${i + 1}`} sx={{ border: 1, borderColor: 'sky.line', bgcolor: 'sky.paper', p: 2, mb: 2 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 1.5 }}><strong>{name} {i + 1}</strong>{editable && <Box>
            <Button size="small" disabled={i === 0} onClick={() => { const next = [...items]; [next[i - 1], next[i]] = [next[i]!, next[i - 1]!]; put(next); }}>上移</Button>
            <Button size="small" color="error" onClick={() => put(items.filter((_, n) => n !== i))}>移除</Button></Box>}
          </Box>
          <Stack sx={{ gap: 2 }}>{fields(item, (c) => put(items.map((x, n) => (n === i ? { ...x, ...c } : x))))}</Stack>
        </Box>
      ))}
      {editable && <Button onClick={() => put([...items, blank])}>新增{name}</Button>}
    </>;
  }
  const text = (label: string, current: string, onText: (v: string) => void, options: { max: number; rows?: number; help?: string; required?: boolean; error?: string | false }) => (
    <TextField fullWidth label={label} value={current} required={options.required} disabled={!editable} multiline={!!options.rows} minRows={options.rows} error={!!options.error} helperText={options.error || options.help} onChange={(e) => onText(e.target.value)} slotProps={{ htmlInput: { maxLength: options.max } }} />
  );
  const section = (title: string, children: ReactNode) => <Box component="section" sx={{ mb: 6 }}><Typography component="h3" sx={{ fontSize: 20, mb: 2 }}>{title}</Typography>{children}</Box>;

  return <>
    <SectionHeading index="WEBSITE" title="網站內容" />
    {section('節慶裝飾', <FormControlLabel control={<Switch checked={value.seasonal === 'christmas'} disabled={!editable} onChange={(e) => set({ seasonal: e.target.checked ? 'christmas' : 'none' })} />} label="顯示聖誕裝飾（燈串、雪花、吊飾與聖誕 logo）" />)}
    {section('首頁主視覺', list('hero', '輪播', { imageId: null, tab: '', title: '', subtitle: '', cta: '', link: '' }, (h, change) => <>
      {pick('背景圖片', h.imageId, (imageId) => change({ imageId }))}
      {text('標籤', h.tab, (tab) => change({ tab }), { max: 20 })}{text('標題', h.title, (title) => change({ title }), { max: 60, rows: 1, required: true })}{text('說明', h.subtitle, (subtitle) => change({ subtitle }), { max: 200 })}
      {text('按鈕文字', h.cta, (cta) => change({ cta }), { max: 20 })}{text('按鈕連結', h.link, (link) => change({ link }), { max: 500, error: !isLink(h.link) && '請填本站路徑（/ 開頭）或 https:// 網址', help: '本站路徑（例如 /courses/christmas-tree-keyring、/#calendar）或 https:// 網址' })}
    </>))}
    {section('核心手作課程', list('crafts', '項目', { name: '', imageId: null }, (c, change) => <>{text('名稱', c.name, (name) => change({ name }), { max: 30, required: true, help: '和照片牆的標籤同名時，點選會直接篩選照片' })}{pick('圖片', c.imageId, (imageId) => change({ imageId }))}</>))}
    {section('關於', <Stack sx={{ gap: 2 }}>{text('標題', value.about.title, (title) => set({ about: { ...value.about, title } }), { max: 60 })}{text('內容', value.about.text, (t) => set({ about: { ...value.about, text: t } }), { max: 5000, rows: 6, help: '空一行分段；可用 **粗體**' })}{pick('關於照片', value.about.imageId, (imageId) => set({ about: { ...value.about, imageId } }))}</Stack>)}
    {section('聊聊合作', <Stack sx={{ gap: 2 }}>
      <LinesField label="合作項目（一行一項）" lines={value.cooperation.items} disabled={!editable} onChange={(items) => set({ cooperation: { ...value.cooperation, items } })} />
      {pick('合作照片', value.cooperation.imageId, (imageId) => set({ cooperation: { ...value.cooperation, imageId } }))}
    </Stack>)}
    {section('老師', list('team', '老師', { name: '', skill: '', bio: '', imageId: null, instagram: '', instagramName: '' }, (t, change) => <>
      {pick('老師照片', t.imageId, (imageId) => change({ imageId }))}
      {text('名字', t.name, (name) => change({ name }), { max: 40, required: true })}{text('專長', t.skill, (skill) => change({ skill }), { max: 60 })}{text('介紹', t.bio, (bio) => change({ bio }), { max: 3000, rows: 4, help: '空一行分段；可用 **粗體**' })}
      {text('Instagram 網址', t.instagram, (instagram) => change({ instagram }), { max: 500, error: !isHttps(t.instagram) && '網址須以 https:// 開頭' })}{text('Instagram 帳號', t.instagramName, (instagramName) => change({ instagramName }), { max: 60 })}
    </>))}
    {section('照片牆篩選', list('tagGroups', '篩選群組', { name: '', tags: [] }, (g, change) => <>{text('群組名稱', g.name, (name) => change({ name }), { max: 20, required: true })}<TagsField key={g.name} label="標籤（用頓號分隔）" tags={g.tags} disabled={!editable} onChange={(tags) => change({ tags })} /></>))}
    {section(`照片牆（${value.gallery.length} 張）`, <>
      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 2 }}>
        {value.gallery.map((g, i) => <Box key={g.imageId} sx={{ border: 1, borderColor: 'sky.line', bgcolor: 'sky.paper', p: 1 }}>
          <Box component="img" src={urls[g.imageId]} alt={g.tags.join('、') || `照片 ${i + 1}`} loading="lazy" sx={{ width: '100%', aspectRatio: '1', objectFit: 'cover', display: 'block', mb: 1 }} />
          <TagsField label={`照片 ${i + 1} 標籤`} tags={g.tags} disabled={!editable} onChange={(tags) => set({ gallery: value.gallery.map((x, n) => (n === i ? { ...x, tags } : x)) })} />
          {editable && <Button size="small" color="error" aria-label={`移除照片 ${i + 1}`} onClick={() => set({ gallery: value.gallery.filter((_, n) => n !== i) })}>移除</Button>}
        </Box>)}
      </Box>
      {editable && <Box sx={{ mt: 2 }}><ImagePicker label="新增照片（可一次選多張，會排在最前面）" images={[]} max={20} onChange={(added) => { setUrls((u) => ({ ...u, ...Object.fromEntries(added.map((a) => [a.id, a.url])) })); set({ gallery: [...added.map((a) => ({ imageId: a.id, tags: [] })), ...value.gallery] }); }} /></Box>}
    </>)}
    {section('連結', <Stack sx={{ gap: 2 }}>{(Object.keys(LINKS) as (keyof typeof LINKS)[]).map((k) => <Box key={k}>{text(LINKS[k], value.links[k], (v) => set({ links: { ...value.links, [k]: v.trim() } }), { max: 500, error: !isHttps(value.links[k]) && '網址須以 https:// 開頭', help: k === 'shop' ? '留空就不顯示' : undefined })}</Box>)}</Stack>)}
    {editable && <Box sx={{ position: 'sticky', bottom: 0, bgcolor: 'sky.bg', borderTop: 1, borderColor: 'sky.line', py: 2, display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap', zIndex: 5 }}>
      <LineButton disabled={invalid || state === 'saved' || state === 'saving' || state === 'done'} onClick={() => void save()}>{state === 'saving' ? '儲存中…' : '儲存並更新網站'}</LineButton>
      {state === 'changed' && !error && <Typography variant="body2">{invalid ? '有網址格式不正確，修正後才能儲存' : '有尚未儲存的變更'}</Typography>}
      {state === 'done' && <Alert severity="success">已更新網站</Alert>}
      {!!error && <Box sx={{ flexBasis: '100%' }}><ErrorText error={error} /></Box>}
    </Box>}
  </>;
}

/** Keeps what is being typed (a trailing separator, an empty line) while reporting the clean list. */
function TagsField({ label, tags, disabled, onChange }: { label: string; tags: string[]; disabled: boolean; onChange: (tags: string[]) => void }) {
  const [typed, setTyped] = useState(tags.join('、'));
  return <TextField fullWidth size="small" label={label} value={typed} disabled={disabled} onChange={(e) => { setTyped(e.target.value); onChange(splitTags(e.target.value)); }} />;
}
function LinesField({ label, lines, disabled, onChange }: { label: string; lines: string[]; disabled: boolean; onChange: (lines: string[]) => void }) {
  const [typed, setTyped] = useState(lines.join('\n'));
  return <TextField fullWidth multiline minRows={4} label={label} value={typed} disabled={disabled} onChange={(e) => { setTyped(e.target.value); onChange(e.target.value.split('\n').map((l) => l.trim()).filter(Boolean)); }} />;
}
