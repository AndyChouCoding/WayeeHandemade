/**
 * Studio settings shared by the API (validation) and the admin UI (forms, money display).
 * Ported from the AndyStudio platform (single studio here, no tenants).
 */

/**
 * Currencies the studio may choose. Amounts are stored as integers in the currency's minor unit:
 * `digits` is how many decimals that unit has. TWD is listed with 0 — prices in Taiwan are
 * whole dollars — although ISO 4217 gives it 2.
 */
export const CURRENCIES = {
  TWD: { label: '新台幣', digits: 0 },
  JPY: { label: '日圓', digits: 0 },
  HKD: { label: '港幣', digits: 2 },
  CNY: { label: '人民幣', digits: 2 },
  SGD: { label: '新加坡幣', digits: 2 },
  MYR: { label: '馬來西亞令吉', digits: 2 },
  USD: { label: '美元', digits: 2 },
  EUR: { label: '歐元', digits: 2 },
} as const satisfies Record<string, { label: string; digits: number }>;

export type Currency = keyof typeof CURRENCIES;
export const CURRENCY_CODES = Object.keys(CURRENCIES) as Currency[];

export function isCurrency(value: unknown): value is Currency {
  return typeof value === 'string' && Object.hasOwn(CURRENCIES, value);
}

/**
 * Whether the runtime knows an IANA time zone name, e.g. `Asia/Taipei`. Offsets such as `+08:00`
 * are refused although Intl accepts them: they ignore daylight saving, and PostgreSQL reads
 * their sign the other way round (POSIX).
 */
export function isTimeZone(value: unknown): value is string {
  if (typeof value !== 'string' || !/^[A-Za-z][A-Za-z0-9_+-]*(?:\/[A-Za-z0-9_+-]+)*$/.test(value)) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/** Booking slots start on multiples of this many minutes from midnight (studio time). */
export const SLOT_INTERVALS = [5, 10, 15, 20, 30, 60] as const;
export type SlotInterval = (typeof SLOT_INTERVALS)[number];

/** Inclusive bounds of the numeric booking rules. */
export const BOOKING_RULE_LIMITS = {
  /** 最短提前時間: how long before the start a customer may still book. Up to 30 days. */
  minLeadMinutes: { min: 0, max: 43_200 },
  /** 最遠可預約天數: how far ahead a customer may book. */
  maxAdvanceDays: { min: 1, max: 365 },
  /** 取消期限: how long before the start a customer may still cancel. Up to 30 days. */
  cancelCutoffMinutes: { min: 0, max: 43_200 },
} as const;

export interface StudioSettings {
  timezone: string;
  currency: Currency;
  minLeadMinutes: number;
  maxAdvanceDays: number;
  cancelCutoffMinutes: number;
  slotIntervalMinutes: SlotInterval;
  /** Public bookings start as `pending` until a member confirms them; otherwise `confirmed`. */
  requireConfirmation: boolean;
  /** Whether booking lifecycle and reminder emails may be sent to customers. */
  bookingNotificationsEnabled: boolean;
  /** Whether booking lifecycle emails may be sent to the merchant's administrator. */
  bookingAdminNotificationsEnabled: boolean;
  /** One merchant-managed recipient for booking lifecycle emails; empty disables delivery. */
  bookingAdminNotificationEmail: string;
  mailFromName: string;
  mailReplyTo: string;
  /** The merchant website's origin (`https://shop.example.com`); customer emails link to its booking page. Empty: no link. */
  storefrontUrl: string;
  /** Classroom seats, shared by all class sessions running at the same time. */
  classCapacity: number;
}

/** What a new studio starts with (also the column defaults in the migrations). */
export const DEFAULT_SETTINGS: StudioSettings = {
  timezone: 'Asia/Taipei',
  currency: 'TWD',
  minLeadMinutes: 60,
  maxAdvanceDays: 60,
  cancelCutoffMinutes: 1440,
  slotIntervalMinutes: 30,
  requireConfirmation: false,
  bookingNotificationsEnabled: true,
  bookingAdminNotificationsEnabled: false,
  bookingAdminNotificationEmail: '',
  mailFromName: '',
  mailReplyTo: '',
  storefrontUrl: '',
  classCapacity: 6,
};

/**
 * A website origin emails may link to: HTTPS without path, query or credentials. Plain HTTP only for
 * localhost (development). Empty means "no website".
 */
export function isStorefrontUrl(value: unknown): value is string {
  if (value === '') return true;
  if (typeof value !== 'string' || value.length > 200) return false;
  try {
    const url = new URL(value);
    const local = url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname);
    return (url.protocol === 'https:' || local) && url.origin === value.replace(/\/$/, '') && !url.username && !url.password;
  } catch {
    return false;
  }
}
