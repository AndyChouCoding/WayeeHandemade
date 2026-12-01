import type { MailMessage } from './mailer.ts';

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);

export function passwordResetMail(to: { email: string; name: string }, link: string, ttlMinutes: number, studioName: string): MailMessage {
  const text = [
    `${to.name} 您好：`,
    '',
    `我們收到重設 ${studioName} 後台密碼的申請。請在 ${ttlMinutes} 分鐘內開啟以下連結設定新密碼（連結只能使用一次）：`,
    '',
    link,
    '',
    '如果不是您本人申請，請忽略這封信，您的密碼不會改變。',
  ].join('\n');
  const html = `<p>${escapeHtml(to.name)} 您好：</p>
<p>我們收到重設 ${escapeHtml(studioName)} 後台密碼的申請。請在 ${ttlMinutes} 分鐘內開啟以下連結設定新密碼（連結只能使用一次）：</p>
<p><a href="${escapeHtml(link)}">設定新密碼</a></p>
<p>如果不是您本人申請，請忽略這封信，您的密碼不會改變。</p>`;
  return { to: to.email, subject: `重設後台密碼｜${studioName}`, text, html };
}
