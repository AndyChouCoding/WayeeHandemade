import { isIP } from 'node:net';
import { z } from 'zod';
import { fromDatabase, HttpError } from './errors.ts';

export const NO_STORE = { 'Cache-Control': 'no-store, private', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff' } as const;

export function json(data: unknown, status = 200, headers: HeadersInit = {}): Response {
  if (status === 204) return new Response(null, { status, headers: { ...NO_STORE, ...headers } });
  return Response.json(data, { status, headers: { ...NO_STORE, ...headers } });
}

/** Error → JSON `{ statusCode, code?, message }`. Unexpected errors are logged and hidden. */
export function errorResponse(error: unknown): Response {
  const known = error instanceof HttpError ? error : error instanceof z.ZodError ? validationError(error) : fromDatabase(error);
  if (known) return json({ statusCode: known.status, ...(known.code && { code: known.code }), message: known.message, ...known.extra }, known.status);
  console.error('Unhandled API error', error instanceof Error ? `${error.name}: ${error.message}` : error);
  return json({ statusCode: 500, code: 'INTERNAL_ERROR', message: 'Internal server error' }, 500);
}

function validationError(error: z.ZodError): HttpError {
  const messages = error.issues.slice(0, 5).map((issue) => `${issue.path.join('.') || 'body'}: ${issue.message}`);
  return new HttpError(400, 'VALIDATION_FAILED', messages.join('; '));
}

/**
 * Rejects cross-site writes: the browser's Sec-Fetch-Site and Origin must match this host. Host
 * is checked as well because request.url can name the internal listener behind a proxy.
 */
export function assertSameOrigin(request: Request): void {
  const origin = request.headers.get('origin');
  const host = request.headers.get('host') || new URL(request.url).host;
  try {
    if (request.headers.get('sec-fetch-site') === 'cross-site' || (origin && new URL(origin).host !== host)) throw new Error();
  } catch {
    throw new HttpError(403, 'INVALID_ORIGIN', 'Cross-site request refused');
  }
}

/** Reads a JSON object body of at most `limit` bytes. */
export async function readJson(request: Request, limit = 16_384): Promise<Record<string, unknown>> {
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) throw new HttpError(415, 'JSON_REQUIRED', 'Send application/json');
  const bytes = await readBytes(request, limit);
  try {
    const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error();
    return parsed as Record<string, unknown>;
  } catch {
    throw new HttpError(400, 'INVALID_BODY', 'The body must be a JSON object');
  }
}

/** Streams the body, refusing anything larger than `limit` bytes without buffering it. */
export async function readBytes(request: Request, limit: number): Promise<Uint8Array> {
  const declared = Number(request.headers.get('content-length') ?? 0);
  if (declared > limit) throw new HttpError(413, 'BODY_TOO_LARGE', 'Request body too large');
  const reader = request.body?.getReader();
  if (!reader) throw new HttpError(400, 'INVALID_BODY', 'Missing body');
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const part = await reader.read();
    if (part.done) break;
    size += part.value.byteLength;
    if (size > limit) {
      await reader.cancel();
      throw new HttpError(413, 'BODY_TOO_LARGE', 'Request body too large');
    }
    chunks.push(part.value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}

const privateAddress = (ip: string) =>
  /^(?:10\.|127\.|169\.254\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|::1$|f[cd][0-9a-f]{2}:|fe80:|::ffff:(?:10\.|127\.|192\.168\.))/i.test(ip);

/**
 * The client address for rate limits. X-Forwarded-For is only trusted behind a proxy that sets it
 * (Vercel always overwrites it; elsewhere set TRUST_PROXY=true): the right-most public hop wins.
 * Otherwise every request shares one bucket, which still bounds abuse.
 */
export function clientIp(request: Request, env: Record<string, string | undefined> = process.env): string {
  if (env.TRUST_PROXY !== 'true' && env.VERCEL !== '1') return 'unknown';
  const hops = (request.headers.get('x-forwarded-for') ?? '').split(',').map((part) => part.trim()).filter(Boolean);
  for (let i = hops.length - 1; i >= 0; i -= 1) {
    if (!isIP(hops[i]!)) return 'unknown';
    if (!privateAddress(hops[i]!)) return hops[i]!;
  }
  return 'unknown';
}
