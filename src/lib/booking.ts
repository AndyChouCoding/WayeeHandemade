export type Tenant = {
  name: string; slug: string; timezone: string; currency: string;
  minLeadMinutes: number; maxAdvanceDays: number; cancelCutoffMinutes: number; requireConfirmation: boolean;
  /** Priced TWD services are paid with LINE Pay before the booking counts (absent: older API, off). */
  onlinePayment?: boolean;
};
/** imageUrl: the service's photo uploaded in the admin (null or absent when there is none). */
export type Service = { id: string; name: string; description: string; durationMin: number; priceAmount: number; currency: string; imageUrl?: string | null };
export type Staff = { id: string; displayName: string; title: string; serviceIds: string[] };
export type Slot = { staffId: string; start: string; end: string; startLocal: string };
export type Availability = { timezone: string; slots: Slot[] };
export type Booking = {
  /** staff is null for seats in a class session. */
  id: string; serviceName: string; staff: { id: string; displayName: string } | null;
  session?: { kind: 'fixed' | 'open' | 'market' } | null; people?: number; priceText?: string;
  start: string; end: string; startLocal: string; endLocal: string;
  status: 'pending' | 'confirmed' | 'cancelled' | 'completed' | 'no_show' | 'awaiting_payment';
  priceAmount: number; currency: string; cancellable: boolean; cancelDeadlineLocal: string;
  /** LINE Pay payment of the booking; null or absent when it was not paid online. */
  paymentStatus?: 'unpaid' | 'paid' | 'partially_refunded' | 'refunded' | null;
};
/**
 * manageTokenEmailed: the API will also email the code (older API versions omit it).
 * payment: the booking is held until paid on `paymentUrl`; the code comes after payment.
 */
export type CreatedBooking = { booking: Booking; manageToken?: string; manageTokenEmailed?: boolean; payment?: { orderId: string; paymentUrl: string } };
export type PaymentResult = {
  state: 'waiting' | 'processing' | 'paid' | 'cancelled' | 'expired' | 'failed';
  booking?: Booking; manageToken?: string; manageTokenEmailed?: boolean;
};
export type RecoveryChallenge = { challengeId: string; expiresInSeconds: number };
export type RecoveryResult = { sessionToken: string; expiresInSeconds: number; bookings: Booking[] };
export type Catalog = { tenant: Tenant; services: Service[]; staff: Staff[] };

export class BookingError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

export function errorMessage(error: unknown, action: 'read' | 'book' | 'manage' = 'read'): string {
  if (error instanceof BookingError) {
    if (error.status === 429) return '操作次數較多，請稍後再試。';
    if (error.status === 404) return action === 'manage' ? '找不到預約，管理碼可能有誤或預約已結束。' : '目前尚未開放線上預約，請聯絡工作室。';
    if (error.code === 'CANCEL_CUTOFF_PASSED') return '已超過線上取消期限，請聯絡工作室。';
    if (error.code === 'BOOKING_NOT_ACTIVE') return '這筆預約已無法取消，請重新查詢最新狀態。';
    if (error.code === 'SESSION_FULL') return '這個場次的座位剛剛被預約，剩餘名額不足。請調整人數或換個時段。';
    if (error.code === 'SESSION_CLOSED') return '這個場次已停止線上預約，請選擇其他場次或用 LINE 詢問。';
    if (error.status === 409) return '這個時段剛被預約，請重新選擇可預約時段。';
    if (error.status === 400) return '資料格式不正確，請檢查姓名、Email 與預約內容。';
    if (error.code === 'NOT_CONFIGURED') return '線上預約尚未設定完成，請聯絡工作室。';
    if (error.code === 'PAYMENT_UNAVAILABLE') return '目前無法連線到 LINE Pay，預約未成立，請稍後再試。';
    if (error.code === 'PAYMENT_NOT_CONFIGURED') return '線上付款尚未設定完成，請聯絡工作室。';
    if (error.code === 'RECOVERY_CODE_INVALID') return '驗證碼無效或已過期，請重新確認或再次申請。';
    if (error.code === 'RECOVERY_SESSION_INVALID') return '查詢時效已過，請重新驗證。';
  }
  return action === 'book'
    ? '暫時無法確認送出結果。請先聯絡工作室確認是否已收到預約，避免重複送出。'
    : '暫時無法連線，請稍後重試。';
}

/** No automatic retries: a timed-out mutation may already have succeeded. */
/** credentials: 'same-origin' only for the booking and payment-result calls (LINE Pay receipt cookie). */
export async function bookingRequest<T>(path: string, options: { body?: unknown; signal?: AbortSignal; credentials?: RequestCredentials } = {}): Promise<T> {
  const timeout = AbortSignal.timeout(options.body === undefined ? 8_000 : 20_000);
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
  const response = await fetch(`/api/booking/${path}`, {
    method: options.body === undefined ? 'GET' : 'POST',
    headers: options.body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    cache: 'no-store', credentials: options.credentials ?? 'omit', signal,
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new BookingError(response.status, typeof data?.code === 'string' ? data.code : 'REQUEST_FAILED');
  if (data === null) throw new BookingError(502, 'INVALID_RESPONSE');
  return data as T;
}

// AndyStudio intentionally stores TWD in whole dollars (unlike ISO's two decimals).
export function formatPrice(amount: number, currency: string): string {
  const digits = currency === 'TWD' || currency === 'JPY' ? 0 : 2;
  return new Intl.NumberFormat('zh-TW', { style: 'currency', currency, minimumFractionDigits: digits, maximumFractionDigits: digits }).format(amount / 10 ** digits);
}

export function localDate(now: Date, timezone: string): string {
  const parts = new Intl.DateTimeFormat('en', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const get = (key: string) => parts.find((p) => p.type === key)!.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function bookingNote(people: number, message: string): string {
  if (!Number.isSafeInteger(people) || people < 1 || people > 999) throw new Error('請填寫 1–999 的整數人數。');
  const note = `需求人數：${people} 人（人數及團體費用待工作室確認）${message.trim() ? '\n' + message.trim() : ''}`;
  if (note.length > 1000) throw new Error('備註過長，請縮短內容。');
  return note;
}

export const bookingStatuses: Record<Booking['status'], string> = {
  awaiting_payment: '待付款', pending: '待工作室確認', confirmed: '已確認', cancelled: '已取消', completed: '已完成', no_show: '未到場',
};

export const paymentStatuses: Record<NonNullable<Booking['paymentStatus']>, string> = {
  unpaid: '未付款', paid: '已以 LINE Pay 付款', partially_refunded: '已部分退款', refunded: '已退款',
};

/** Whether booking this service sends the customer to LINE Pay first. */
export const paysOnline = (tenant: Tenant, service: Service | undefined) =>
  !!tenant.onlinePayment && !!service && service.priceAmount > 0 && service.currency === 'TWD';

/** The payment page from the API: LINE Pay only (or this site's development mock). */
export function safePaymentUrl(url: string, here: string): string | undefined {
  try {
    const parsed = new URL(url, here);
    if (parsed.origin === new URL(here).origin && parsed.pathname === '/api/booking/payment/linepay/mock') return parsed.toString();
    return parsed.protocol === 'https:' && (parsed.hostname === 'line.me' || parsed.hostname.endsWith('.line.me')) ? parsed.toString() : undefined;
  } catch {
    return undefined;
  }
}
