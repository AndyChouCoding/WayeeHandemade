import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { withTx } from '../../src/server/db/client.ts';
import { createService, createStaff } from '../../src/server/catalog.ts';
import { setWorkingHours, createException } from '../../src/server/schedules.ts';
import { createBooking, setBookingStatus } from '../../src/server/bookings.ts';
import { memoryOutbox } from '../../src/server/mail/mailer.ts';
import { handlePublicBooking } from '../../src/server/routes/public.ts';
import { runMaintenance } from '../../src/server/maintenance.ts';
import { call, freshDatabase, publicRequest, taipeiDate } from './helpers.mjs';

let cleanup;
let service;
let person;
const sys = (tx) => ({ tx, userId: null });
const pub = (path, body, headers) => call(handlePublicBooking, publicRequest(path, body, headers), path.split('?')[0].split('/'));

before(async () => {
  cleanup = await freshDatabase();
  await withTx(async (tx) => {
    service = await createService(sys(tx), { name: '陶土體驗', durationMin: 60, bufferAfterMin: 30, priceAmount: 1200 });
    person = await createStaff(sys(tx), { displayName: '老師 A', serviceIds: [service.id] });
    const hours = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, start: '09:00', end: '18:00' }));
    await setWorkingHours(sys(tx), person.id, { hours });
  });
});
after(async () => cleanup?.());

test('public catalog lists active services and staff with the old proxy contract', async () => {
  const studio = await pub('studio');
  assert.equal(studio.status, 200);
  assert.equal(studio.body.timezone, 'Asia/Taipei');
  assert.equal(studio.headers.get('cache-control'), 'no-store, private');
  const services = await pub('services');
  assert.deepEqual(services.body.map((s) => s.name), ['陶土體驗']);
  const staff = await pub(`staff?serviceId=${service.id}`);
  assert.deepEqual(staff.body[0].serviceIds, [service.id]);
  assert.equal((await pub('unknown')).status, 404);
  assert.equal((await pub('services?evil=1')).body.code, 'INVALID_QUERY');
  assert.equal((await pub('studio', {})).status, 405);
});

test('booking an offered slot, double booking, manage and cancel', async () => {
  const day = taipeiDate(3);
  const availability = await pub(`availability?serviceId=${service.id}&from=${day}&to=${day}`);
  assert.equal(availability.status, 200);
  assert.ok(availability.body.slots.length > 5);
  const slot = availability.body.slots[0];
  assert.equal(slot.startLocal, `${day}T09:00`);
  memoryOutbox().length = 0;
  const created = await pub('bookings', { serviceId: service.id, start: slot.start, customer: { name: '王小明', email: 'ming@example.test', phone: '0912-345-678' } });
  assert.equal(created.status, 201);
  assert.equal(created.body.booking.status, 'confirmed');
  assert.equal(created.body.manageToken.length, 43);
  assert.equal(created.body.manageTokenEmailed, true);
  const mail = memoryOutbox().find((m) => m.to === 'ming@example.test');
  assert.ok(mail, 'confirmation email sent after the response');
  assert.match(mail.text, new RegExp(created.body.manageToken));

  const again = await pub('bookings', { serviceId: service.id, start: slot.start, customer: { name: '別人', email: 'other@example.test' } });
  assert.equal(again.status, 409);
  assert.equal(again.body.code, 'SLOT_UNAVAILABLE');
  // 09:00 + 60 min + 30 min buffer: 09:30 and 10:00 are gone, 10:30 is offered.
  const after1 = await pub(`availability?serviceId=${service.id}&from=${day}&to=${day}`);
  assert.equal(after1.body.slots[0].startLocal, `${day}T10:30`);

  const managed = await pub('manage', { token: created.body.manageToken });
  assert.equal(managed.body.id, created.body.booking.id);
  assert.equal(managed.body.cancellable, true);
  const cancelled = await pub('manage/cancel', { token: created.body.manageToken, reason: '改期' });
  assert.equal(cancelled.body.status, 'cancelled');
  assert.ok(memoryOutbox().some((m) => m.subject.startsWith('預約已取消')));
  const twice = await pub('manage/cancel', { token: created.body.manageToken });
  assert.equal(twice.body.code, 'BOOKING_NOT_ACTIVE');
  assert.equal((await pub('manage', { token: 'x'.repeat(43) })).status, 404);
});

test('concurrent bookings of one staff member cannot overlap (exclusion constraint)', async () => {
  const start = new Date(`${taipeiDate(4)}T05:00:00Z`);
  const attempt = (i) => withTx((tx) => createBooking(sys(tx), {
    serviceId: service.id, staffId: person.id, start, customer: { name: `C${i}`, email: `c${i}@example.test` }, status: 'confirmed', source: 'admin',
  })).then(() => 'ok', (e) => e);
  const results = await Promise.all([1, 2, 3].map(attempt));
  assert.equal(results.filter((r) => r === 'ok').length, 1);
  assert.ok(results.filter((r) => r !== 'ok').every((e) => e.cause?.constraint === 'bookings_no_overlap' || e.constraint === 'bookings_no_overlap'));
});

test('closures remove availability; cross-site posts and bad bodies are refused', async () => {
  const day = taipeiDate(6);
  await withTx((tx) => createException(sys(tx), { kind: 'off', start: `${day}T00:00`, end: `${day}T23:59`, note: '公休' }));
  const closed = await pub(`availability?serviceId=${service.id}&from=${day}&to=${day}`);
  assert.deepEqual(closed.body.slots, []);
  const cross = await pub('manage', { token: 'x'.repeat(43) }, { origin: 'https://evil.example' });
  assert.equal(cross.body.code, 'INVALID_ORIGIN');
  const bad = await call(handlePublicBooking, new Request('http://127.0.0.1:3001/api/booking/manage', {
    method: 'POST', headers: { host: '127.0.0.1:3001', 'content-type': 'text/plain' }, body: 'x',
  }), ['manage']);
  assert.equal(bad.body.code, 'JSON_REQUIRED');
  const big = await pub('manage', { token: 'x'.repeat(9000) });
  assert.equal(big.body.code, 'BODY_TOO_LARGE');
});

test('lost management code: email verification, attempt limit, session, cancel', async () => {
  const start = new Date(`${taipeiDate(5)}T03:00:00Z`);
  const { id } = await withTx((tx) => createBooking(sys(tx), {
    serviceId: service.id, staffId: person.id, start, customer: { name: 'Lin Mei', email: 'mei@example.test' }, status: 'confirmed', source: 'public',
  }));
  memoryOutbox().length = 0;
  // Unknown customers get the same answer and no email.
  const unknown = await pub('recovery/request', { name: 'Nobody', contactType: 'email', contact: 'nobody@example.test' });
  assert.equal(unknown.status, 200);
  assert.ok(unknown.body.challengeId);
  assert.equal(memoryOutbox().length, 0);

  const first = await pub('recovery/request', { name: 'lin mei', contactType: 'email', contact: 'MEI@example.test' });
  const code = /驗證碼：(\d{6})/.exec(memoryOutbox().at(-1).text)[1];
  const wrong = code === '000000' ? '111111' : '000000';
  for (let i = 0; i < 5; i += 1) {
    const r = await pub('recovery/verify', { challengeId: first.body.challengeId, code: wrong });
    assert.equal(r.body.code, 'RECOVERY_CODE_INVALID');
  }
  // The five failures were committed: the right code no longer works.
  const locked = await pub('recovery/verify', { challengeId: first.body.challengeId, code });
  assert.equal(locked.body.code, 'RECOVERY_CODE_INVALID');

  const second = await pub('recovery/request', { name: 'Lin Mei', contactType: 'email', contact: 'mei@example.test' });
  const code2 = /驗證碼：(\d{6})/.exec(memoryOutbox().at(-1).text)[1];
  const verified = await pub('recovery/verify', { challengeId: second.body.challengeId, code: code2 });
  assert.equal(verified.status, 200);
  assert.deepEqual(verified.body.bookings.map((b) => b.id), [id]);
  const listed = await pub('recovery/bookings', { sessionToken: verified.body.sessionToken });
  assert.equal(listed.body.length, 1);
  const cancelled = await pub('recovery/cancel', { sessionToken: verified.body.sessionToken, bookingId: id });
  assert.equal(cancelled.body.status, 'cancelled');
  assert.equal((await pub('recovery/bookings', { sessionToken: 'y'.repeat(43) })).body.code, 'RECOVERY_SESSION_INVALID');
});

test('reminders are queued for later and delivered by the maintenance sweep only when due', async () => {
  const start = new Date(`${taipeiDate(10)}T04:00:00Z`);
  const { id } = await withTx((tx) => createBooking(sys(tx), {
    serviceId: service.id, staffId: person.id, start, customer: { name: 'R', email: 'r@example.test' }, status: 'pending', source: 'admin',
  }));
  await withTx((tx) => setBookingStatus(sys(tx), id, 'confirmed'));
  memoryOutbox().length = 0;
  const result = await runMaintenance();
  assert.equal(result.emailsSent, 1, 'the confirmation, not the reminder (due in 9 days)');
  assert.ok(memoryOutbox().every((m) => !m.subject.startsWith('明日預約提醒')));
});

test('public booking is rate limited per client', async () => {
  process.env.TRUST_PROXY = 'true';
  const headers = { 'x-forwarded-for': '203.0.113.9' };
  let last;
  for (let i = 0; i < 11; i += 1) last = await pub('bookings', { serviceId: service.id, start: new Date().toISOString(), customer: { name: 'x', email: 'x@example.test' } }, headers);
  assert.equal(last.status, 429);
  assert.equal(last.body.code, 'RATE_LIMITED');
  delete process.env.TRUST_PROXY;
});
