/** An error with an HTTP status and an optional machine-readable code (e.g. BOOKING_CONFLICT). */
export class HttpError extends Error {
  readonly status: number;
  readonly code: string | undefined;
  readonly extra: Record<string, unknown>;
  constructor(status: number, code: string | undefined, message: string, extra: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

export const badRequest = (message: string, code?: string) => new HttpError(400, code, message);
export const notFound = (message = 'Not found') => new HttpError(404, undefined, message);
export const forbidden = (message = 'Forbidden') => new HttpError(403, undefined, message);
export const conflict = (code: string | undefined, message: string, extra: Record<string, unknown> = {}) => new HttpError(409, code, message, extra);

interface PgError { code?: string; constraint?: string }

/** The PostgreSQL error behind a (possibly Drizzle-wrapped) error, if any. */
export function pgError(err: unknown): PgError | undefined {
  let current: unknown = err;
  for (let depth = 0; current && depth < 4; depth++) {
    const code = (current as PgError).code;
    if (typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code)) return current as PgError;
    current = (current as { cause?: unknown }).cause;
  }
  return undefined;
}

/** Constraint violations become 409s instead of 500s (same mapping as the AndyStudio API). */
export function fromDatabase(err: unknown): HttpError | undefined {
  const pg = pgError(err);
  if (!pg) return undefined;
  if (pg.code === '23505') return conflict(undefined, 'Already exists');
  if (pg.code === '23P01') {
    if (pg.constraint === 'bookings_no_overlap') return conflict('BOOKING_CONFLICT', 'The staff member already has a booking at this time');
    return conflict(undefined, 'Overlaps an existing entry');
  }
  if (pg.code === '23503') return conflict('IN_USE', 'Still referenced by other records, e.g. bookings');
  if (pg.code === '23514') return badRequest('A value is outside the allowed range');
  return undefined;
}
