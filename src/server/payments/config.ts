import { HttpError } from '../errors.ts';
import { HttpLinePayClient, type LinePayClient } from './linepay.ts';
import { mockLinePay } from './mock-linepay.ts';

/*
 * Online payment is on when LINE_PAY_CHANNEL_ID and LINE_PAY_CHANNEL_SECRET are set. Half a
 * configuration refuses priced bookings (503) rather than silently taking them unpaid.
 *
 * LINE_PAY_ENV: sandbox (default) | production | mock. `mock` is an in-process stand-in for local
 * development and end-to-end tests, refused in production builds.
 */

export interface LinePayConfig {
  client: LinePayClient;
  /** Public origin that LINE Pay redirects the customer back to. */
  siteUrl: string;
  /** Seals the management token until the paid customer sees it (MANAGE_TOKEN_KEY). */
  sealKey: string;
}

type Holder = { override?: LinePayClient | null };
const holder: Holder = ((globalThis as { __wayeeLinePay?: Holder }).__wayeeLinePay ??= {});

/** Tests: use `client` instead of the environment's (null = payments off, undefined = environment). */
export function setLinePayClient(client: LinePayClient | null | undefined): void {
  holder.override = client;
}

const notConfigured = (message: string) => new HttpError(503, 'PAYMENT_NOT_CONFIGURED', message);

function siteOrigin(env: Record<string, string | undefined>): string | undefined {
  try {
    const url = new URL(env.SITE_URL ?? '');
    const local = url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname);
    return url.protocol === 'https:' || local ? url.origin : undefined;
  } catch {
    return undefined;
  }
}

/** The payment configuration, null when online payment is off. Throws 503 when half configured. */
export function linePayConfig(env: Record<string, string | undefined> = process.env): LinePayConfig | null {
  if (holder.override === null) return null;
  const mode = env.LINE_PAY_ENV || 'sandbox';
  let client: LinePayClient;
  if (holder.override) {
    client = holder.override;
  } else if (mode === 'mock') {
    if (env.NODE_ENV === 'production') throw notConfigured('LINE_PAY_ENV=mock is for development only');
    client = mockLinePay();
  } else {
    const id = env.LINE_PAY_CHANNEL_ID?.trim();
    const secret = env.LINE_PAY_CHANNEL_SECRET?.trim();
    if (!id && !secret) return null;
    if (!id || !secret) throw notConfigured('Set both LINE_PAY_CHANNEL_ID and LINE_PAY_CHANNEL_SECRET');
    if (mode !== 'sandbox' && mode !== 'production') throw notConfigured('LINE_PAY_ENV must be sandbox, production or mock');
    client = new HttpLinePayClient(id, secret, mode);
  }
  const siteUrl = siteOrigin(env);
  if (!siteUrl) throw notConfigured('SITE_URL must be the https:// origin of this site');
  const sealKey = env.MANAGE_TOKEN_KEY ?? '';
  if (!/^[0-9a-f]{64}$/i.test(sealKey)) throw notConfigured('MANAGE_TOKEN_KEY (64 hex characters) is required for online payment');
  return { client, siteUrl, sealKey };
}

/** Whether online payment is on, for the storefront (never throws). */
export function onlinePaymentEnabled(): boolean {
  try {
    return linePayConfig() !== null;
  } catch {
    return true;
  }
}
