import { createHmac, randomUUID } from 'node:crypto';

/*
 * LINE Pay Online API v3 (https://developers-pay.line.me/zh/online-api-v3): Request → the customer
 * approves on LINE Pay → Confirm captures the money. Check answers what happened when a Confirm
 * result was lost; Refund returns all or part of a captured payment.
 *
 * Every call ends in one of three outcomes: `ok`, `declined` (LINE Pay answered with an error code,
 * nothing happened) or `unknown` (timeout, network or a temporary error: it may have happened).
 */

export type LinePayEnv = 'sandbox' | 'production' | 'mock';

export type LinePayResult<T> =
  | { outcome: 'ok'; info: T }
  | { outcome: 'declined'; code: string; message: string }
  | { outcome: 'unknown'; code: string; message: string };

export interface PaymentRequest {
  orderId: string;
  amount: number;
  currency: 'TWD';
  packageName: string;
  productName: string;
  confirmUrl: string;
  cancelUrl: string;
}

/** Check API answers (returnCode): what the customer and LINE Pay did with a request. */
export type CheckState = 'waiting' | 'authorized' | 'cancelled' | 'failed' | 'completed';

export interface LinePayClient {
  request(input: PaymentRequest): Promise<LinePayResult<{ transactionId: string; paymentUrl: string }>>;
  confirm(transactionId: string, amount: number, currency: 'TWD'): Promise<LinePayResult<{ transactionId: string }>>;
  check(transactionId: string): Promise<LinePayResult<{ state: CheckState }>>;
  refund(transactionId: string, refundAmount: number): Promise<LinePayResult<{ refundTransactionId: string }>>;
}

const HOSTS = { sandbox: 'https://sandbox-api-pay.line.me', production: 'https://api-pay.line.me' } as const;
/** Read timeouts recommended by LINE Pay (at least 10 / 40 / 20 / 20 seconds). */
const TIMEOUTS = { request: 15_000, confirm: 40_000, check: 20_000, refund: 20_000 } as const;

/** Temporary errors: the call may be retried and its effect is unknown. */
const UNKNOWN_CODES = /^(?:190\d|1198|1199|1999|9000)$/;
const CHECK_STATES: Record<string, CheckState> = { '0000': 'waiting', '0110': 'authorized', '0121': 'cancelled', '0122': 'failed', '0123': 'completed' };

/** HMAC-SHA256 of channelSecret + apiPath + (body or query string) + nonce, Base64. */
export function signature(secret: string, apiPath: string, payload: string, nonce: string): string {
  return createHmac('sha256', secret).update(secret + apiPath + payload + nonce).digest('base64');
}

/**
 * JSON.parse that keeps integers of 16 or more digits (transaction ids) as strings: as numbers they
 * would be rounded, e.g. 2023010112345678910 → 2023010112345678800.
 */
export function parseLinePayJson(text: string): unknown {
  return JSON.parse(text.replace(/([:[,]\s*)(-?\d{16,})(?=\s*[,}\]])/g, '$1"$2"'));
}

const digits = (value: unknown): string | undefined => {
  const text = typeof value === 'number' ? String(value) : value;
  return typeof text === 'string' && /^\d{1,20}$/.test(text) ? text : undefined;
};

type Answer = { returnCode?: unknown; returnMessage?: unknown; info?: Record<string, unknown> };

export class HttpLinePayClient implements LinePayClient {
  private readonly channelId: string;
  private readonly channelSecret: string;
  private readonly env: 'sandbox' | 'production';
  private readonly fetchImpl: typeof fetch;

  constructor(channelId: string, channelSecret: string, env: 'sandbox' | 'production', fetchImpl: typeof fetch = fetch) {
    this.channelId = channelId;
    this.channelSecret = channelSecret;
    this.env = env;
    this.fetchImpl = fetchImpl;
  }

  private async call(method: 'GET' | 'POST', apiPath: string, body: unknown, timeout: number): Promise<{ code: string; message: string; info: Record<string, unknown> } | { failure: 'unknown'; message: string }> {
    const nonce = randomUUID();
    const text = body === undefined ? '' : JSON.stringify(body);
    let response: Response;
    try {
      response = await this.fetchImpl(HOSTS[this.env] + apiPath, {
        method,
        headers: {
          'Content-Type': 'application/json',
          'X-LINE-ChannelId': this.channelId,
          'X-LINE-Authorization-Nonce': nonce,
          'X-LINE-Authorization': signature(this.channelSecret, apiPath, text, nonce),
        },
        body: method === 'POST' ? text : undefined,
        signal: AbortSignal.timeout(timeout),
        cache: 'no-store',
      });
    } catch (error) {
      return { failure: 'unknown', message: error instanceof Error ? error.name : 'network error' };
    }
    let parsed: Answer;
    try {
      parsed = parseLinePayJson(await response.text()) as Answer;
    } catch {
      return { failure: 'unknown', message: `HTTP ${response.status} without JSON` };
    }
    // Error bodies have been documented both as returnCode/returnMessage and resultCode/statusMessage.
    const raw = parsed?.returnCode ?? (parsed as { resultCode?: unknown })?.resultCode;
    const code = typeof raw === 'number' ? String(raw).padStart(4, '0') : typeof raw === 'string' ? raw : '';
    const message = String(parsed?.returnMessage ?? (parsed as { statusMessage?: unknown })?.statusMessage ?? '').slice(0, 200);
    if (!code) return { failure: 'unknown', message: `HTTP ${response.status}` };
    return { code, message, info: parsed.info && typeof parsed.info === 'object' ? parsed.info : {} };
  }

  private failed<T>(answer: { code: string; message: string } | { failure: 'unknown'; message: string }): LinePayResult<T> {
    if ('failure' in answer) return { outcome: 'unknown', code: 'NETWORK', message: answer.message };
    return { outcome: UNKNOWN_CODES.test(answer.code) ? 'unknown' : 'declined', code: answer.code, message: answer.message };
  }

  async request(input: PaymentRequest) {
    const answer = await this.call('POST', '/v3/payments/request', {
      amount: input.amount,
      currency: input.currency,
      orderId: input.orderId,
      packages: [{ id: 'booking', amount: input.amount, name: input.packageName, products: [{ name: input.productName, quantity: 1, price: input.amount }] }],
      redirectUrls: { confirmUrl: input.confirmUrl, cancelUrl: input.cancelUrl },
    }, TIMEOUTS.request);
    if ('failure' in answer || answer.code !== '0000') return this.failed<{ transactionId: string; paymentUrl: string }>(answer);
    const transactionId = digits(answer.info.transactionId);
    const paymentUrl = (answer.info.paymentUrl as { web?: unknown } | undefined)?.web;
    if (!transactionId || typeof paymentUrl !== 'string') return { outcome: 'unknown', code: 'INVALID_ANSWER', message: 'Request answer without transactionId or paymentUrl.web' } as const;
    return { outcome: 'ok', info: { transactionId, paymentUrl } } as const;
  }

  async confirm(transactionId: string, amount: number, currency: 'TWD') {
    const answer = await this.call('POST', `/v3/payments/${transactionId}/confirm`, { amount, currency }, TIMEOUTS.confirm);
    if ('failure' in answer || answer.code !== '0000') return this.failed<{ transactionId: string }>(answer);
    return { outcome: 'ok', info: { transactionId } } as const;
  }

  async check(transactionId: string) {
    const answer = await this.call('GET', `/v3/payments/requests/${transactionId}/check`, undefined, TIMEOUTS.check);
    if ('failure' in answer) return this.failed<{ state: CheckState }>(answer);
    const state = CHECK_STATES[answer.code];
    if (!state) return this.failed<{ state: CheckState }>(answer);
    return { outcome: 'ok', info: { state } } as const;
  }

  async refund(transactionId: string, refundAmount: number) {
    const answer = await this.call('POST', `/v3/payments/${transactionId}/refund`, { refundAmount }, TIMEOUTS.refund);
    if ('failure' in answer || answer.code !== '0000') return this.failed<{ refundTransactionId: string }>(answer);
    const refundTransactionId = digits(answer.info.refundTransactionId);
    if (!refundTransactionId) return { outcome: 'unknown', code: 'INVALID_ANSWER', message: 'Refund answer without refundTransactionId' } as const;
    return { outcome: 'ok', info: { refundTransactionId } } as const;
  }
}
