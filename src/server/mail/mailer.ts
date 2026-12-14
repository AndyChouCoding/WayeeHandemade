import { createTransport, type Transporter } from 'nodemailer';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
  /** Display name for the From header; the address always comes from MAIL_FROM. */
  fromName?: string;
  replyTo?: string;
}

type Holder = { transport?: Transporter; key?: string; outbox?: MailMessage[] };
const holder: Holder = ((globalThis as { __wayeeMail?: Holder }).__wayeeMail ??= {});

/**
 * SMTP_URL (e.g. smtps://user:pass@smtp.resend.com:465) and MAIL_FROM ("微雨漫作 <hello@example.com>").
 * MAIL_TRANSPORT=memory keeps messages in memory instead (unit and integration tests).
 */
export function mailConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.MAIL_TRANSPORT === 'memory' || (!!env.SMTP_URL && !!env.MAIL_FROM);
}

/** Messages kept by MAIL_TRANSPORT=memory, oldest first. */
export function memoryOutbox(): MailMessage[] {
  return (holder.outbox ??= []);
}

function address(from: string): string {
  return /<([^>]+)>/.exec(from)?.[1]?.trim() ?? from.trim();
}

/**
 * Sends one email. Bodies can carry secrets (codes, reset links), so nothing here logs them.
 * Throws when mail is not configured: callers check mailConfigured() first.
 */
export async function sendMail(message: MailMessage, env: NodeJS.ProcessEnv = process.env): Promise<void> {
  if (env.MAIL_TRANSPORT === 'memory') {
    memoryOutbox().push(message);
    return;
  }
  if (!env.SMTP_URL || !env.MAIL_FROM) throw new Error('Mail is not configured (SMTP_URL, MAIL_FROM)');
  const key = `${env.SMTP_URL}\n${env.MAIL_FROM}`;
  if (!holder.transport || holder.key !== key) {
    holder.transport = createTransport(env.SMTP_URL);
    holder.key = key;
  }
  const { fromName, ...mail } = message;
  const from = fromName ? { name: fromName, address: address(env.MAIL_FROM) } : env.MAIL_FROM;
  await holder.transport.sendMail({ from, ...mail });
}
