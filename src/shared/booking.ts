import { CURRENCIES, type Currency } from './settings.ts';

/**
 * Booking domain rules shared by the API (validation) and the admin UIs (forms).
 * See docs/phases/phase-3-booking.md.
 */

/** Inclusive bounds of a service's fields; the database checks the same (drizzle/0009). */
export const SERVICE_LIMITS = {
  name: { max: 100 },
  description: { max: 2000 },
  durationMin: { min: 5, max: 1440 },
  bufferMin: { min: 0, max: 240 },
  /** In minor units: 10 million TWD, or 100 000.00 USD. */
  priceAmount: { min: 0, max: 10_000_000 },
} as const;

export const STAFF_LIMITS = {
  displayName: { max: 100 },
  title: { max: 100 },
} as const;

export const CUSTOMER_LIMITS = {
  name: { max: 100 },
  phone: { min: 6, max: 20 },
  email: { max: 254 },
  note: { max: 1000 },
} as const;

/**
 * A phone number as people type it → the form customers are matched by: separators removed,
 * digits with an optional leading +. "0912-345 678" → "0912345678". Null if it is not a phone number.
 */
export function normalizePhone(value: string): string | null {
  const compact = value.trim().replace(/[\s\-().]/g, '');
  if (!/^\+?\d+$/.test(compact)) return null;
  const digits = compact.replace('+', '').length;
  return digits >= CUSTOMER_LIMITS.phone.min && digits <= CUSTOMER_LIMITS.phone.max ? compact : null;
}

/** Minor units → a display string: (150000, 'TWD') → "$150,000", (1999, 'USD') → "US$19.99". */
export function formatMoney(amount: number, currency: Currency, locale = 'zh-TW'): string {
  const digits = CURRENCIES[currency].digits;
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(amount / 10 ** digits);
}

/** A price typed by a person (major units, e.g. "19.99") → minor units, or null if it has too many decimals. */
export function toMinorUnits(value: string | number, currency: Currency): number | null {
  const text = String(value).trim();
  const digits = CURRENCIES[currency].digits;
  const pattern = digits === 0 ? /^\d+$/ : new RegExp(`^\\d+(?:\\.\\d{1,${digits}})?$`);
  if (!pattern.test(text)) return null;
  const [whole, fraction = ''] = text.split('.');
  return Number(whole) * 10 ** digits + Number(fraction.padEnd(digits, '0') || 0);
}

/** Minor units → the major-unit string a form shows (1999, 'USD') → "19.99". */
export function fromMinorUnits(amount: number, currency: Currency): string {
  const digits = CURRENCIES[currency].digits;
  return digits === 0 ? String(amount) : (amount / 10 ** digits).toFixed(digits);
}
