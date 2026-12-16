import assert from 'node:assert/strict';
import { test } from 'node:test';
import { handlePublicBooking } from '../src/server/routes/public.ts';
import { clientIp } from '../src/server/http.ts';
import { addMonths, monthGrid, sessionsOf, sessionWhen } from '../src/lib/classes.ts';
import { openSlots, peakPeople } from '../src/shared/classes.ts';
import { addDays, bookingNote, formatPrice, localDate } from '../src/lib/booking.ts';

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
const call = async (path, options) => {
  const response = await handlePublicBooking(request(path, { ...options, headers: { host: 'localhost:3001', ...options?.headers } }), path.split('?')[0].split('/'), () => {});
  return { status: response.status, body: await response.json(), headers: response.headers };
};

test('public API answers only its fixed routes, methods and query parameters', async () => {
  assert.equal((await call('admin')).body.code, 'NOT_FOUND');
  assert.equal((await call('__proto__')).body.code, 'NOT_FOUND');
  assert.equal((await call('services', post({}))).body.code, 'METHOD_NOT_ALLOWED');
  assert.equal((await call('bookings')).body.code, 'METHOD_NOT_ALLOWED');
  assert.equal((await call('services?x=1')).body.code, 'INVALID_QUERY');
  assert.equal((await call('staff?serviceId=a&serviceId=b')).body.code, 'INVALID_QUERY');
  assert.equal((await call(`availability?from=${'1'.repeat(101)}`)).body.code, 'INVALID_QUERY');
});

test('mutation guard rejects cross-site, malformed origin, non-JSON and oversized body', async () => {
  assert.equal((await call('manage', post({ token: 'x' }, { origin: 'https://evil.test' }))).body.code, 'INVALID_ORIGIN');
  assert.equal((await call('manage', post({ token: 'x' }, { 'sec-fetch-site': 'cross-site' }))).body.code, 'INVALID_ORIGIN');
  assert.equal((await call('manage', post({ token: 'x' }, { origin: 'not a url' }))).body.code, 'INVALID_ORIGIN');
  assert.equal((await call('manage', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{}' })).body.code, 'JSON_REQUIRED');
  assert.equal((await call('manage', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '[1]' })).body.code, 'INVALID_BODY');
  assert.equal((await call('manage', post({ token: 'x'.repeat(9000) }))).body.code, 'BODY_TOO_LARGE');
});

test('missing database configuration fails closed with no-store headers', async () => {
  const saved = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  const result = await call('services');
  assert.equal(result.status, 503);
  assert.equal(result.body.code, 'NOT_CONFIGURED');
  assert.equal(result.headers.get('cache-control'), 'no-store, private');
  if (saved) process.env.DATABASE_URL = saved;
});

test('client IP comes from X-Forwarded-For only behind a trusted proxy, rightmost public hop', () => {
  const req = (xff) => new Request('http://localhost/', { headers: { 'x-forwarded-for': xff } });
  assert.equal(clientIp(req('198.51.100.7'), {}), 'unknown');
  assert.equal(clientIp(req('198.51.100.7, 203.0.113.5, 10.0.0.2'), { TRUST_PROXY: 'true' }), '203.0.113.5');
  assert.equal(clientIp(req('198.51.100.7'), { VERCEL: '1' }), '198.51.100.7');
  assert.equal(clientIp(req('not-an-ip'), { TRUST_PROXY: 'true' }), 'unknown');
});

test('class calendar: month cells, month steps and session labels', () => {
  const cells = monthGrid('2026-12');
  assert.equal(cells.length % 7, 0);
  assert.equal(cells.indexOf('2026-12-01'), 2, '1 December 2026 is a Tuesday');
  assert.equal(cells.filter(Boolean).length, 31);
  assert.equal(monthGrid('2028-02').filter(Boolean).length, 29);
  assert.deepEqual([addMonths('2026-12', 1), addMonths('2027-01', -1)], ['2027-01', '2026-12']);
  assert.equal(sessionWhen({ date: '2026-12-18', startTime: '19:30', endTime: null }), '12/18（五）19:30');
  const s = (over) => ({ kind: 'fixed', state: 'open', courseSlug: 'a', choices: [], ...over });
  assert.equal(sessionsOf([s({}), s({ state: 'closed' }), s({ courseSlug: 'b' }), s({ kind: 'open', courseSlug: null, choices: [{ category: 'x', works: [{ slug: 'a' }] }] })], 'a').length, 2);
});
test('classroom seats: the busiest moment counts, back-to-back classes do not add up', () => {
  const at = (h, m = 0) => new Date(Date.UTC(2026, 0, 1, h, m));
  const people = [{ start: at(10), end: at(12), people: 3 }, { start: at(11), end: at(13), people: 2 }, { start: at(13), end: at(14), people: 6 }];
  assert.equal(peakPeople(people, at(10), at(11)), 3);
  assert.equal(peakPeople(people, at(10), at(13)), 5);
  assert.equal(peakPeople(people, at(13), at(14)), 6);
  assert.equal(peakPeople(people, at(8), at(10)), 0);
  assert.equal(openSlots(at(10), at(11)).length, 0);
});
