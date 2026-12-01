import assert from 'node:assert/strict';
import { test } from 'node:test';
import { proxyBooking, trustedClientIp } from '../src/lib/booking-proxy.ts';
import { addDays, bookingNote, formatPrice, localDate } from '../src/lib/booking.ts';

const env = { STUDIO_API_URL: 'http://localhost:3000', STUDIO_TENANT_SLUG: 'wayee' };
const request = (path, options) => new Request('http://localhost:3001/api/booking/' + path, options);
const post = (body, headers = {}) => ({ method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
test('formats whole-dollar TWD and minor-unit USD correctly', () => {
  assert.match(formatPrice(800, 'TWD'), /800/);
  assert.match(formatPrice(1234, 'USD'), /12\.34/);
});
test('calendar dates follow tenant time zone across UTC midnight and month rollover', () => {
  assert.equal(localDate(new Date('2026-10-31T23:30:00Z'), 'Asia/Taipei'), '2026-11-01');
  assert.equal(localDate(new Date('2026-10-31T23:30:00Z'), 'America/Los_Angeles'), '2026-10-31');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
});
test('people are bounded integer notes, not booked capacity', () => {
  assert.match(bookingNote(3, '親子'), /需求人數：3 人.*待工作室確認/);
  for (const n of [0, -1, 1.2, NaN, 1000]) assert.throws(() => bookingNote(n, ''));
  assert.throws(() => bookingNote(1, 'x'.repeat(1000)));
});
test('proxy only calls configured public tenant and does not forward credentials or client IP', async () => {
  const r = await proxyBooking(request('staff?serviceId=abc', { headers: { cookie: 'secret', authorization: 'secret', 'x-forwarded-for': 'spoof' } }), ['staff'], env, async (url, options) => {
    assert.equal(String(url), 'http://localhost:3000/public/wayee/staff?serviceId=abc');
    assert.deepEqual(options.headers, { Accept: 'application/json' });
    assert.equal(options.redirect, 'error');
    assert.equal(options.cache, 'no-store');
    return Response.json([]);
  });
  assert.equal(r.status, 200);
  assert.match(r.headers.get('cache-control'), /no-store/);
});
test('proxy rejects arbitrary routes, methods, query injection and missing config', async () => {
  const never = () => { throw new Error('must not fetch'); };
  assert.equal((await proxyBooking(request('auth'), ['auth'], env, never)).status, 404);
  assert.equal((await proxyBooking(request('constructor'), ['constructor'], env, never)).status, 404);
  assert.equal((await proxyBooking(request('bookings'), ['bookings'], env, never)).status, 405);
  assert.equal((await proxyBooking(request('services?token=secret'), ['services'], env, never)).status, 400);
  assert.equal((await proxyBooking(request('staff?serviceId=a&serviceId=b'), ['staff'], env, never)).status, 400);
  assert.equal((await proxyBooking(request('studio'), ['studio'], {}, never)).status, 503);
  assert.equal((await proxyBooking(request('studio'), ['studio'], { ...env, STUDIO_TENANT_SLUG: '../admin' }, never)).status, 503);
});
test('mutation guard rejects cross-site, malformed origin, non-JSON and oversized body', async () => {
  for (const origin of ['https://evil.example', 'null', 'invalid']) {
    assert.equal((await proxyBooking(request('manage', post({ token: 'x' }, { origin })), ['manage'], env)).status, 403);
  }
  assert.equal((await proxyBooking(request('manage', { method: 'POST', body: '{}' }), ['manage'], env)).status, 415);
  assert.equal((await proxyBooking(request('manage', post({ token: 'x'.repeat(9000) })), ['manage'], env)).status, 413);
});
test('management token remains in JSON body; no upstream cookies or details leak', async () => {
  const r = await proxyBooking(request('manage', post({ token: 't'.repeat(43) })), ['manage'], env, async (url, options) => {
    assert.equal(new URL(url).search, '');
    assert.equal(JSON.parse(options.body).token, 't'.repeat(43));
    return Response.json({ code: 'CANCEL_CUTOFF_PASSED', message: 'private detail' }, { status: 409, headers: { 'set-cookie': 'secret' } });
  });
  assert.equal(r.status, 409);
  assert.deepEqual(await r.json(), { code: 'CANCEL_CUTOFF_PASSED' });
  assert.equal(r.headers.get('set-cookie'), null);
});
test('proxy exposes only the fixed recovery endpoints and keeps secrets in JSON bodies', async () => {
  for (const path of ['recovery/request', 'recovery/verify', 'recovery/bookings', 'recovery/cancel']) {
    const r = await proxyBooking(request(path, post({ sessionToken: 's'.repeat(43) })), path.split('/'), env, async (url, options) => {
      assert.equal(String(url), `http://localhost:3000/public/wayee/${path}`);
      assert.deepEqual(JSON.parse(options.body), { sessionToken: 's'.repeat(43) });
      return Response.json({ ok: true });
    });
    assert.equal(r.status, 200);
  }
});
test('upstream network and invalid JSON fail safely', async () => {
  for (const fetcher of [async () => { throw new Error('secret host'); }, async () => new Response('<html>error</html>')]) {
    const r = await proxyBooking(request('studio'), ['studio'], env, fetcher);
    assert.equal(r.status, 502);
    assert.deepEqual(await r.json(), { code: 'UPSTREAM_UNAVAILABLE' });
  }
});

test('client IP is forwarded only behind a trusted proxy, from the rightmost public hop', async () => {
  const xff = (value) => new Request('http://localhost:3001/api/booking/studio', { headers: value ? { 'x-forwarded-for': value } : {} });
  // Off by default: the original behaviour, nothing forwarded.
  assert.equal(trustedClientIp(xff('203.0.113.10'), undefined), undefined);
  assert.equal(trustedClientIp(xff('203.0.113.10'), 'false'), undefined);
  // cloudflared appends the real client last; visitor-supplied values sit to its left.
  assert.equal(trustedClientIp(xff('198.51.100.1, 203.0.113.10'), 'true'), '203.0.113.10');
  // Private hops added by proxies in front of the app are skipped (IPv4, mapped IPv4, IPv6).
  assert.equal(trustedClientIp(xff('203.0.113.10, 172.20.0.5, 10.0.0.2, ::ffff:192.168.1.4, fd00::1'), 'true'), '203.0.113.10');
  assert.equal(trustedClientIp(xff('2001:db8::7'), 'true'), '2001:db8::7');
  // Missing, all-private or malformed nearest hops never yield an address (no header injection).
  for (const value of [undefined, '10.0.0.2', '127.0.0.1, ::1', '203.0.113.10, not-an-ip', '203.0.113.10, 198.51.100.9:443']) {
    assert.equal(trustedClientIp(xff(value), 'true'), undefined, String(value));
  }

  const seen = [];
  const fetcher = async (_url, options) => { seen.push(options.headers['X-Forwarded-For']); return Response.json({}); };
  await proxyBooking(xff('198.51.100.1, 203.0.113.10'), ['studio'], { ...env, STOREFRONT_TRUST_PROXY: 'true' }, fetcher);
  await proxyBooking(xff('198.51.100.1, 203.0.113.10'), ['studio'], env, fetcher);
  assert.deepEqual(seen, ['203.0.113.10', undefined]);
});
