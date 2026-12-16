import { formatLocalDateTime } from '../../shared/time.ts';
import type { MailMessage } from './mailer.ts';

export type AdminBookingMailKind = 'created' | 'confirmed' | 'rescheduled' | 'cancelled';

export interface AdminBookingMailDetails {
  to: string;
  customerName: string;
  customerEmail?: string;
  customerPhone?: string;
  studioName: string;
  serviceName: string;
  people?: number;
  priceText?: string;
  lineName?: string;
  start: Date;
  timezone: string;
  previousStart?: Date;
  status: string;
  /** Paid online and not fully refunded (cancellations: the studio decides about a refund). */
  paidAmount?: number;
}

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);

/** Merchant-facing booking lifecycle email. Dates are rendered in the merchant's time zone. */
export function adminBookingMail(kind: AdminBookingMailKind, details: AdminBookingMailDetails): MailMessage {
  const time = formatLocalDateTime(details.start, details.timezone).replace('T', ' ');
  const oldTime = details.previousStart && formatLocalDateTime(details.previousStart, details.timezone).replace('T', ' ');
  const subject = {
    created: `新預約通知｜${details.studioName}`,
    confirmed: `預約已確認｜${details.studioName}`,
    rescheduled: `預約已改期｜${details.studioName}`,
    cancelled: `預約已取消｜${details.studioName}`,
  }[kind];
  const message = {
    created: '有一筆新預約。',
    confirmed: '一筆預約已確認。',
    rescheduled: '一筆預約已改期。',
    cancelled: '一筆預約已取消。',
  }[kind];
  const status = { awaiting_payment: '待付款', pending: '待確認', confirmed: '已確認', cancelled: '已取消', completed: '已完成', no_show: '未到' }[details.status] ?? details.status;
  const rows = [
    '管理者您好：',
    message,
    `商家：${details.studioName}`,
    `顧客：${details.customerName}`,
    ...(details.customerEmail ? [`顧客 Email：${details.customerEmail}`] : []),
    ...(details.customerPhone ? [`顧客電話：${details.customerPhone}`] : []),
    ...(details.lineName ? [`LINE 暱稱：${details.lineName}`] : []),
    `${details.people ? '課程' : '服務'}：${details.serviceName}`,
    ...(details.people ? [`人數：${details.people} 人`] : []),
    ...(details.priceText ? [`費用：${details.priceText}`] : []),
    `狀態：${status}`,
    ...(oldTime && kind === 'rescheduled' ? [`原時間：${oldTime}`] : []),
    `時間：${time}（${details.timezone}）`,
    ...(details.paidAmount ? [`已透過 LINE Pay 付款 NT$${details.paidAmount}${kind === 'cancelled' ? '，請至後台預約詳情決定是否退款。' : '。'}`] : []),
    '請登入商家後台查看完整預約資料。',
  ];
  const text = rows.join('\n');
  const html = rows.map((row) => `<p>${escapeHtml(row)}</p>`).join('\n');
  return { to: details.to, subject, text, html };
}
