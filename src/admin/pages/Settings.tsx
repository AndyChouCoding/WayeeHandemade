import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import FormControlLabel from '@mui/material/FormControlLabel';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import {
  BOOKING_RULE_LIMITS,
  CURRENCIES,
  CURRENCY_CODES,
  isStorefrontUrl,
  isTimeZone,
  SLOT_INTERVALS,
  type StudioSettings as SettingsFields,
} from '@/shared';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { api } from '../api';
import ErrorText from '../components/ErrorText';
import LineButton from '../components/LineButton';
import SectionHeading from '../components/SectionHeading';
import { useSession } from '../session';

const TIME_ZONES = Intl.supportedValuesOf('timeZone');

/** 90 → "1 小時 30 分鐘", 2880 → "2 天". */
function formatMinutes(minutes: number): string {
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const rest = minutes % 60;
  return [days && `${days} 天`, hours && `${hours} 小時`, rest && `${rest} 分鐘`].filter(Boolean).join(' ');
}

type NumberRule = keyof typeof BOOKING_RULE_LIMITS;
const RULES: { key: NumberRule; label: string; unit: string; help: (value: number) => string }[] = [
  {
    key: 'minLeadMinutes',
    label: '最短提前時間',
    unit: '分鐘',
    help: (v) => (v === 0 ? '顧客可預約到開始前一刻' : `顧客最晚在開始前 ${formatMinutes(v)}預約`),
  },
  { key: 'maxAdvanceDays', label: '最遠可預約', unit: '天', help: (v) => `顧客最多可預約 ${v} 天後的時段` },
  {
    key: 'cancelCutoffMinutes',
    label: '取消期限',
    unit: '分鐘',
    help: (v) => (v === 0 ? '顧客在開始前都可自行取消' : `顧客最晚在開始前 ${formatMinutes(v)}自行取消`),
  },
];

export default function Settings() {
  const { can } = useSession();
  const editable = can('settings:write');
  const [saved, setSaved] = useState<SettingsFields | null>(null);
  const [form, setForm] = useState<SettingsFields | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    api
      .settings()
      .then(({ updatedAt: _, ...fields }) => {
        setSaved(fields);
        setForm(fields);
      })
      .catch(setError);
  }, []);

  const changes = useMemo(() => {
    if (!saved || !form) return {};
    return Object.fromEntries(Object.entries(form).filter(([key, value]) => saved[key as keyof SettingsFields] !== value)) as Partial<SettingsFields>;
  }, [saved, form]);

  if (!form) {
    return (
      <>
        <SectionHeading index="SETTINGS" title="商家設定" />
        <ErrorText error={error} />
      </>
    );
  }

  const set = <K extends keyof SettingsFields>(key: K, value: SettingsFields[K]) => {
    setDone(false);
    setForm({ ...form, [key]: value });
  };
  const outOfRange = (key: NumberRule) => {
    const { min, max } = BOOKING_RULE_LIMITS[key];
    const value = form[key];
    return !Number.isInteger(value) || value < min || value > max;
  };
  const adminEmailInvalid = form.bookingAdminNotificationsEnabled && form.bookingAdminNotificationEmail.trim() === '';
  const storefrontUrlInvalid = !isStorefrontUrl(form.storefrontUrl.trim());
  const invalid = !isTimeZone(form.timezone) || RULES.some((r) => outOfRange(r.key)) || adminEmailInvalid || storefrontUrlInvalid;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { updatedAt: _, ...fields } = await api.updateSettings(changes);
      setSaved(fields);
      setForm(fields);
      setDone(true);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <SectionHeading index="SETTINGS" title="商家設定" />
      <ErrorText error={error} />
      <Stack component="form" onSubmit={onSubmit} sx={{ gap: 6, maxWidth: 560 }}>
        <Stack sx={{ gap: 2.5 }}>
          <Typography sx={{ letterSpacing: '.16em' }}>地區</Typography>
          <Autocomplete
            options={TIME_ZONES}
            value={form.timezone}
            onChange={(_, value) => value && set('timezone', value)}
            disabled={!editable}
            disableClearable
            renderInput={(params) => <TextField {...params} label="時區" helperText="班表、預約日期與通知都以此時區顯示" />}
          />
          <TextField
            select
            label="幣別"
            value={form.currency}
            onChange={(e) => set('currency', e.target.value as SettingsFields['currency'])}
            disabled={!editable}
            helperText="服務價格使用此幣別"
          >
            {CURRENCY_CODES.map((code) => (
              <MenuItem key={code} value={code}>
                {code}・{CURRENCIES[code].label}
              </MenuItem>
            ))}
          </TextField>
        </Stack>

        <Stack sx={{ gap: 2.5 }}>
          <Typography sx={{ letterSpacing: '.16em' }}>預約規則</Typography>
          <TextField
            select
            label="時段間隔"
            value={form.slotIntervalMinutes}
            onChange={(e) => set('slotIntervalMinutes', Number(e.target.value) as SettingsFields['slotIntervalMinutes'])}
            disabled={!editable}
            helperText="可預約時段的起點，例如 30 分鐘：10:00、10:30、11:00…"
          >
            {SLOT_INTERVALS.map((minutes) => (
              <MenuItem key={minutes} value={minutes}>
                {minutes} 分鐘
              </MenuItem>
            ))}
          </TextField>
          {RULES.map((rule) => {
            const { min, max } = BOOKING_RULE_LIMITS[rule.key];
            return (
              <TextField
                key={rule.key}
                type="number"
                label={`${rule.label}（${rule.unit}）`}
                value={Number.isNaN(form[rule.key]) ? '' : form[rule.key]}
                onChange={(e) => set(rule.key, e.target.value === '' ? NaN : Number(e.target.value))}
                disabled={!editable}
                error={outOfRange(rule.key)}
                helperText={outOfRange(rule.key) ? `請輸入 ${min}～${max} 的整數` : rule.help(form[rule.key])}
                slotProps={{ htmlInput: { min, max, step: 1 } }}
              />
            );
          })}
          <FormControlLabel
            control={<Switch checked={form.requireConfirmation} onChange={(e) => set('requireConfirmation', e.target.checked)} disabled={!editable} />}
            label="線上預約需人工確認"
          />
          <Typography sx={{ mt: -1.5, fontSize: 13, color: 'sky.muted' }}>
            開啟後，顧客送出的預約為「待確認」，由成員確認後才成立；關閉則直接成立。
          </Typography>
          <FormControlLabel
            control={<Switch checked={form.bookingNotificationsEnabled} onChange={(e) => set('bookingNotificationsEnabled', e.target.checked)} disabled={!editable} />}
            label="寄送預約通知與前一天提醒"
          />
          <Typography sx={{ mt: -1.5, fontSize: 13, color: 'sky.muted' }}>
            顧客會收到收件確認（需人工確認時）、確認、改期、取消與前一天提醒信；線上預約的第一封信附上管理碼。
          </Typography>
          {saved?.bookingNotificationsEnabled === false && (
            <Typography role="status" sx={{ fontSize: 13, color: 'warning.main' }}>
              目前沒有寄信給顧客：顧客不會收到預約確認，也不會收到管理碼。
            </Typography>
          )}
          <FormControlLabel
            control={<Switch checked={form.bookingAdminNotificationsEnabled} onChange={(e) => set('bookingAdminNotificationsEnabled', e.target.checked)} disabled={!editable} />}
            label="寄送管理者預約通知"
          />
          <Typography sx={{ mt: -1.5, fontSize: 13, color: 'sky.muted' }}>
            開啟後，新預約、確認、改期與取消會通知下方管理者信箱；不寄送前一天提醒。
          </Typography>
          <TextField
            label="管理者通知信箱"
            type="email"
            value={form.bookingAdminNotificationEmail}
            onChange={(e) => set('bookingAdminNotificationEmail', e.target.value)}
            disabled={!editable || busy}
            required={form.bookingAdminNotificationsEnabled}
            error={adminEmailInvalid}
            helperText={adminEmailInvalid ? '開啟管理者通知時，請輸入 Email' : '新預約、確認、改期與取消會寄到這個信箱'}
            slotProps={{ htmlInput: { maxLength: 254 } }}
          />
        </Stack>

        <Stack sx={{ gap: 2.5 }}>
          <Typography sx={{ letterSpacing: '.16em' }}>寄信身分</Typography>
          <Typography sx={{ fontSize: 13, color: 'sky.muted' }}>預約通知由網站的寄信服務（SMTP_URL／MAIL_FROM）寄出。可設定顧客看到的名稱及回覆信箱；留空使用預設值。</Typography>
          <TextField label="寄件者顯示名稱" value={form.mailFromName} onChange={(e) => set('mailFromName', e.target.value)} disabled={!editable || busy} slotProps={{ htmlInput: { maxLength: 100 } }} />
          <TextField label="回覆信箱（Reply-To）" type="email" value={form.mailReplyTo} onChange={(e) => set('mailReplyTo', e.target.value)} disabled={!editable || busy} slotProps={{ htmlInput: { maxLength: 254 } }} helperText="顧客按回覆時寄到這個信箱；實際寄件地址由 MAIL_FROM 設定。" />
          <TextField
            label="網站網址"
            type="url"
            placeholder="https://shop.example.com"
            value={form.storefrontUrl}
            onChange={(e) => set('storefrontUrl', e.target.value.trim())}
            disabled={!editable || busy}
            error={storefrontUrlInvalid}
            helperText={storefrontUrlInvalid ? '請輸入 https:// 開頭、不含路徑的網址，或留空' : '填寫後，預約信會附上「查詢或取消預約」的連結；留空則只附管理碼。'}
            slotProps={{ htmlInput: { maxLength: 200 } }}
          />
        </Stack>

        {editable ? (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
            <LineButton type="submit" disabled={busy || invalid || Object.keys(changes).length === 0}>
              儲存
            </LineButton>
            {done && <Typography sx={{ color: 'sky.muted', fontSize: 14 }}>已儲存</Typography>}
          </Box>
        ) : (
          <Typography sx={{ fontSize: 13, color: 'sky.muted' }}>只有管理員可以變更設定。</Typography>
        )}
      </Stack>
    </>
  );
}
