import { formatLocalDateTime } from '../../shared/time.ts';
import type { MailMessage } from './mailer.ts';

/** `received`: a public booking waiting for the merchant to confirm it. */
export type BookingMailKind = 'received' | 'confirmed' | 'rescheduled' | 'cancelled' | 'reminder';

export interface BookingMailDetails {
  to: string;
  customerName: string;
  studioName: string;
  serviceName: string;
  /** Class sessions: seats and the per-person price as shown. */
  people?: number;
  priceText?: string;
  start: Date;
  timezone: string;
  previousStart?: Date;
  /** The public booking's management token; only in the customer's first email. */
  manageToken?: string;
  /** The merchant website's booking management page, when the merchant set its website address. */
  manageUrl?: string;
}

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);

/** Customer-facing booking email. Dates are always rendered in the merchant's time zone. */
export function bookingMail(kind: BookingMailKind, details: BookingMailDetails): MailMessage {
  const time = formatLocalDateTime(details.start, details.timezone).replace('T', ' ');
  const oldTime = details.previousStart && formatLocalDateTime(details.previousStart, details.timezone).replace('T', ' ');
  const subject = {
    received: `已收到預約，待商家確認｜${details.studioName}`,
    confirmed: `預約已確認｜${details.studioName}`,
    rescheduled: `預約時間已變更｜${details.studioName}`,
    cancelled: `預約已取消｜${details.studioName}`,
    reminder: `明日預約提醒｜${details.studioName}`,
  }[kind];
  const message = {
    received: '我們已收到您的預約，商家確認後會再寄信通知您。',
    confirmed: '您的預約已確認。',
    rescheduled: '您的預約時間已變更。',
    cancelled: '您的預約已取消。',
    reminder: '提醒您明天有一筆預約。',
  }[kind];
  const rows = [
    `${details.customerName} 您好：`,
    message,
    `商家：${details.studioName}`,
    `${details.people ? '課程' : '服務'}：${details.serviceName}`,
    ...(details.people ? [`人數：${details.people} 人`] : []),
    ...(details.priceText ? [`費用：${details.priceText}`] : []),
    ...(oldTime && kind === 'rescheduled' ? [`原時間：${oldTime}`] : []),
    `時間：${time}（${details.timezone}）`,
  ];
  const manage = details.manageToken
    ? [`管理碼：${details.manageToken}`, '可用管理碼查詢或取消這筆預約；請妥善保存，不要轉寄給他人。']
    : [];
  const link = details.manageToken && details.manageUrl ? `查詢或取消預約：${details.manageUrl}` : undefined;
  const text = [...rows, ...manage, ...(link ? [link] : [])].join('\n');
  const html = [
    ...rows.map((row) => `<p>${escapeHtml(row)}</p>`),
    ...(details.manageToken
      ? [`<p>管理碼：<code>${escapeHtml(details.manageToken)}</code></p>`, `<p>${escapeHtml(manage[1]!)}</p>`]
      : []),
    ...(link ? [`<p>查詢或取消預約：<a href="${escapeHtml(details.manageUrl!)}">${escapeHtml(details.manageUrl!)}</a></p>`] : []),
  ].join('\n');
  return { to: details.to, subject, text, html };
}
