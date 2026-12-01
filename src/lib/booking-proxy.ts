import { isIP } from 'node:net';

const allowed: Record<string, { method: string; query: string[]; upstream: string }> = {
  studio: { method: 'GET', query: [], upstream: '' },
  services: { method: 'GET', query: [], upstream: '/services' },
  staff: { method: 'GET', query: ['serviceId'], upstream: '/staff' },
  availability: { method: 'GET', query: ['serviceId', 'staffId', 'from', 'to'], upstream: '/availability' },
  bookings: { method: 'POST', query: [], upstream: '/bookings' },
  manage: { method: 'POST', query: [], upstream: '/manage' },
  'manage/cancel': { method: 'POST', query: [], upstream: '/manage/cancel' },
  'recovery/request': { method: 'POST', query: [], upstream: '/recovery/request' },
  'recovery/verify': { method: 'POST', query: [], upstream: '/recovery/verify' },
  'recovery/bookings': { method: 'POST', query: [], upstream: '/recovery/bookings' },
  'recovery/cancel': { method: 'POST', query: [], upstream: '/recovery/cancel' },
};

const headers = { 'Cache-Control': 'no-store, private', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff' };
const fail = (status: number, code: string) => Response.json({ code }, { status, headers });

const privateAddress = (ip: string) => {
  const v4 = ip.toLowerCase().startsWith('::ffff:') ? ip.slice(7) : ip;
  if (isIP(v4) === 4) {
    const [a, b] = v4.split('.').map(Number);
    return a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
  }
  const v6 = ip.toLowerCase();
  return v6 === '::1' || /^f[cd]/.test(v6) || /^fe[89ab]/.test(v6);
};

/**
 * The visitor's address, for the API's per-IP public rate limits. Only when the storefront runs behind a
 * trusted proxy (STOREFRONT_TRUST_PROXY=true, e.g. cloudflared) that appends the client address to
 * X-Forwarded-For: the rightmost public entry is the one that proxy saw. Entries a visitor adds themselves
 * sit further left and are ignored, the same rule as the API's Express "trust proxy" for private hops.
 */
export function trustedClientIp(request: Request, trustProxy: string | undefined): string | undefined {
  if (trustProxy !== 'true') return undefined;
  const hops = (request.headers.get('x-forwarded-for') ?? '').split(',').map((part) => part.trim()).filter(Boolean);
  for (let i = hops.length - 1; i >= 0; i -= 1) {
    if (!isIP(hops[i])) return undefined;
    if (!privateAddress(hops[i])) return hops[i];
  }
  return undefined;
}

/**
 * Fixed public endpoints only. Never forward cookies, authorization, or untrusted client IP headers;
 * the only address forwarded is trustedClientIp(), and only when STOREFRONT_TRUST_PROXY=true.
 */
export async function proxyBooking(request: Request, segments: string[], env: { STUDIO_API_URL?: string; STUDIO_TENANT_SLUG?: string; STOREFRONT_TRUST_PROXY?: string }, fetcher: typeof fetch = fetch): Promise<Response> {
  const route = allowed[segments.join('/')];
  if (!route || !Object.hasOwn(allowed, segments.join('/'))) return fail(404, 'NOT_FOUND');
  if (request.method !== route.method) return fail(405, 'METHOD_NOT_ALLOWED');
  let upstream: URL;
  const incoming = new URL(request.url);
  try {
    if (!env.STUDIO_API_URL || !env.STUDIO_TENANT_SLUG || !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(env.STUDIO_TENANT_SLUG)) throw new Error();
    const base = new URL(env.STUDIO_API_URL);
    if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password || base.search || base.hash) throw new Error();
    upstream = new URL(`${base.href.replace(/\/$/, '')}/public/${env.STUDIO_TENANT_SLUG}${route.upstream}`);
  } catch { return fail(503, 'NOT_CONFIGURED'); }
  for (const [key, value] of incoming.searchParams) {
    if (!route.query.includes(key) || incoming.searchParams.getAll(key).length !== 1 || value.length > 100) return fail(400, 'INVALID_QUERY');
    upstream.searchParams.set(key, value);
  }
  let body: string | undefined;
  if (request.method === 'POST') {
    // Check Host as well because request.url can use the internal listener behind a reverse proxy.
    const origin = request.headers.get('origin');
    const host = request.headers.get('host') || incoming.host;
    try {
      if (request.headers.get('sec-fetch-site') === 'cross-site' || (origin && new URL(origin).host !== host)) return fail(403, 'INVALID_ORIGIN');
    } catch { return fail(403, 'INVALID_ORIGIN'); }
    if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) return fail(415, 'JSON_REQUIRED');
    const reader = request.body?.getReader();
    if (!reader) return fail(400, 'INVALID_BODY');
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      while (true) {
        const part = await reader.read();
        if (part.done) break;
        size += part.value.byteLength;
        if (size > 8192) { await reader.cancel(); return fail(413, 'BODY_TOO_LARGE'); }
        chunks.push(part.value);
      }
      const bytes = new Uint8Array(size);
      let offset = 0;
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
      body = new TextDecoder().decode(bytes);
      const parsed = JSON.parse(body);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return fail(400, 'INVALID_BODY');
    } catch { return fail(400, 'INVALID_BODY'); }
  }
  const clientIp = trustedClientIp(request, env.STOREFRONT_TRUST_PROXY);
  try {
    const response = await fetcher(upstream, {
      method: request.method,
      headers: { Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}), ...(clientIp ? { 'X-Forwarded-For': clientIp } : {}) },
      body, cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(15_000),
    });
    const data: unknown = await response.json();
    // Avoid exposing upstream errors or configuration details. Preserve the machine-readable code.
    if (!response.ok) {
      const code = data && typeof data === 'object' && 'code' in data && typeof data.code === 'string' ? data.code : 'REQUEST_FAILED';
      return fail(response.status >= 500 ? 502 : response.status, code);
    }
    return Response.json(data, { status: response.status, headers });
  } catch { return fail(502, 'UPSTREAM_UNAVAILABLE'); }
}
