import type { MailMessage } from './mailer.ts';

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);

export function bookingRecoveryMail(details: { to: string; customerName: string; studioName: string; code: string; ttlMinutes: number }): MailMessage {
  const rows = [
    `${details.customerName} 您好：`,
    `您正在查詢 ${details.studioName} 的預約。`,
    `一次性驗證碼：${details.code}`,
    `驗證碼將於 ${details.ttlMinutes} 分鐘後失效。若不是您本人操作，請忽略此信。`,
  ];
  return {
    to: details.to,
    subject: `預約查詢驗證碼｜${details.studioName}`,
    text: rows.join('\n'),
    html: rows.map((row) => `<p>${escapeHtml(row)}</p>`).join('\n'),
  };
}
