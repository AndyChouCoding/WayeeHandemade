import { randomInt } from 'node:crypto';
import type { CheckState, LinePayClient, LinePayResult, PaymentRequest } from './linepay.ts';

/*
 * An in-process LINE Pay for development, end-to-end and integration tests (LINE_PAY_ENV=mock,
 * never in production builds). Its payment page is /api/booking/payment/linepay/mock, where the
 * "customer" approves or cancels. `failNext` makes the next call of a kind decline or time out.
 */

interface MockTransaction {
  orderId: string;
  amount: number;
  refunded: number;
  state: CheckState;
  confirmUrl: string;
  cancelUrl: string;
}

type Kind = 'request' | 'confirm' | 'check' | 'refund';

export class MockLinePay implements LinePayClient {
  readonly transactions = new Map<string, MockTransaction>();
  readonly calls: { kind: Kind; transactionId?: string; amount?: number }[] = [];
  private readonly failures = new Map<Kind, 'declined' | 'unknown'>();
  private readonly paymentPage: (transactionId: string) => string;

  constructor(paymentPage: (transactionId: string) => string) {
    this.paymentPage = paymentPage;
  }

  /** The next call of `kind` answers declined (code 1150) or unknown (timeout); `capture` still applies. */
  failNext(kind: Kind, outcome: 'declined' | 'unknown'): void {
    this.failures.set(kind, outcome);
  }

  private failure<T>(kind: Kind): LinePayResult<T> | undefined {
    const outcome = this.failures.get(kind);
    if (!outcome) return undefined;
    this.failures.delete(kind);
    return outcome === 'declined' ? { outcome, code: '1150', message: 'mock declined' } : { outcome, code: 'NETWORK', message: 'mock timeout' };
  }

  /** What the customer does on the payment page; returns where the browser goes next. */
  decide(transactionId: string, approve: boolean): string | undefined {
    const t = this.transactions.get(transactionId);
    if (!t || t.state !== 'waiting') return undefined;
    t.state = approve ? 'authorized' : 'cancelled';
    const url = new URL(approve ? t.confirmUrl : t.cancelUrl);
    url.searchParams.set('transactionId', transactionId);
    url.searchParams.set('orderId', t.orderId);
    return url.toString();
  }

  async request(input: PaymentRequest) {
    this.calls.push({ kind: 'request', amount: input.amount });
    const failed = this.failure<{ transactionId: string; paymentUrl: string }>('request');
    if (failed) return failed;
    // 19 digits, like LINE Pay's: beyond Number.MAX_SAFE_INTEGER on purpose.
    const transactionId = `2026${String(randomInt(1e9)).padStart(9, '0')}${String(randomInt(1e6)).padStart(6, '0')}`;
    this.transactions.set(transactionId, { orderId: input.orderId, amount: input.amount, refunded: 0, state: 'waiting', confirmUrl: input.confirmUrl, cancelUrl: input.cancelUrl });
    return { outcome: 'ok', info: { transactionId, paymentUrl: this.paymentPage(transactionId) } } as const;
  }

  async confirm(transactionId: string, amount: number) {
    this.calls.push({ kind: 'confirm', transactionId, amount });
    const t = this.transactions.get(transactionId);
    const failure = this.failures.get('confirm');
    // A timed-out confirm may still have captured: model the worst case.
    if (failure === 'unknown' && t?.state === 'authorized' && t.amount === amount) t.state = 'completed';
    const failed = this.failure<{ transactionId: string }>('confirm');
    if (failed) return failed;
    if (!t) return { outcome: 'declined', code: '1150', message: 'no transaction' } as const;
    if (t.amount !== amount) return { outcome: 'declined', code: '1124', message: 'amount error' } as const;
    if (t.state !== 'authorized') return { outcome: 'declined', code: '1179', message: `state ${t.state}` } as const;
    t.state = 'completed';
    return { outcome: 'ok', info: { transactionId } } as const;
  }

  async check(transactionId: string) {
    this.calls.push({ kind: 'check', transactionId });
    const failed = this.failure<{ state: CheckState }>('check');
    if (failed) return failed;
    const t = this.transactions.get(transactionId);
    if (!t) return { outcome: 'declined', code: '1150', message: 'no transaction' } as const;
    return { outcome: 'ok', info: { state: t.state } } as const;
  }

  async refund(transactionId: string, refundAmount: number) {
    this.calls.push({ kind: 'refund', transactionId, amount: refundAmount });
    const failed = this.failure<{ refundTransactionId: string }>('refund');
    if (failed) return failed;
    const t = this.transactions.get(transactionId);
    if (!t || t.state !== 'completed') return { outcome: 'declined', code: '1179', message: 'cannot refund' } as const;
    if (t.refunded + refundAmount > t.amount) return { outcome: 'declined', code: '1164', message: 'exceeds refundable amount' } as const;
    t.refunded += refundAmount;
    return { outcome: 'ok', info: { refundTransactionId: `2026${String(randomInt(1e9)).padStart(9, '0')}${String(randomInt(1e6)).padStart(6, '0')}` } } as const;
  }
}

type Holder = { mock?: MockLinePay };
const holder: Holder = ((globalThis as { __wayeeMockLinePay?: Holder }).__wayeeMockLinePay ??= {});

/** The development mock, shared across dev-server reloads; its page is on this site. */
export function mockLinePay(): MockLinePay {
  return (holder.mock ??= new MockLinePay((transactionId) => `${process.env.SITE_URL ?? ''}/api/booking/payment/linepay/mock?transactionId=${transactionId}`));
}
