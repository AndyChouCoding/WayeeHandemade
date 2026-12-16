/** Class session rules shared by the API, the storefront and the admin. */

const MINUTE = 60_000;
/** Open sessions are booked in 90-minute slots starting every 30 minutes. */
export const OPEN_SLOT_MINUTES = 90;
export const OPEN_STEP_MINUTES = 30;
export const MAX_PEOPLE = 20;

export interface Occupied { start: Date; end: Date; people: number }

/** Slots of an open session: every step, as long as a whole slot still fits before the end. */
export function openSlots(start: Date, end: Date): { start: Date; end: Date }[] {
  const slots = [];
  for (let t = start.getTime(); t + OPEN_SLOT_MINUTES * MINUTE <= end.getTime(); t += OPEN_STEP_MINUTES * MINUTE) {
    slots.push({ start: new Date(t), end: new Date(t + OPEN_SLOT_MINUTES * MINUTE) });
  }
  return slots;
}

/** The most people present at any one moment of `[start, end)`. */
export function peakPeople(occupied: readonly Occupied[], start: Date, end: Date): number {
  const inside = occupied.filter((o) => o.start < end && o.end > start);
  const moments = [start, ...inside.map((o) => o.start).filter((t) => t > start)];
  return Math.max(0, ...moments.map((t) => inside.reduce((n, o) => n + (o.start <= t && t < o.end ? o.people : 0), 0)));
}

/** "NT$690／人", the free-text price, or a fallback. */
export function classPriceLabel(price: { priceAmount: number | null; priceText: string }): string {
  if (price.priceAmount !== null) return price.priceAmount === 0 ? '免費' : `NT$${price.priceAmount.toLocaleString('en-US')}／人`;
  return price.priceText || '費用請以 LINE 詢問';
}
