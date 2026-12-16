import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { withTx } from '../../src/server/db/client.ts';
import { upsertOwner } from '../../src/server/auth/accounts.ts';
import { createCourse, CourseInput } from '../../src/server/courses.ts';
import { createSession, SessionInput } from '../../src/server/sessions.ts';
import { memoryOutbox } from '../../src/server/mail/mailer.ts';
import { setLinePayClient } from '../../src/server/payments/config.ts';
import { handleAdmin } from '../../src/server/routes/admin.ts';
import { handlePublicBooking } from '../../src/server/routes/public.ts';
import { adminRequest, call, freshDatabase, publicRequest, taipeiDate } from './helpers.mjs';

let cleanup;
let cookie;
const courses = {};
const sys = (tx) => ({ tx, userId: null });
// A different client address per request: these tests are not about the per-IP limit.
let ip = 1;
const pub = (path, body) => {
  process.env.TRUST_PROXY = 'true';
  return call(handlePublicBooking, publicRequest(path, body, { 'x-forwarded-for': `8.8.${(ip >> 8) & 255}.${ip++ & 255}` }), path.split('?')[0].split('/'));
};
const admin = (method, path, body) => call(handleAdmin, adminRequest(method, path, { body, cookie }), path.split('?')[0].split('/'));
const session = (input) => withTx((tx) => createSession(sys(tx), SessionInput.parse(input)));
const guest = (n) => ({ name: `客人${n}`, email: `s${n}@example.test` });
const listed = async (day, id) => (await pub(`sessions?from=${day}&to=${day}`)).body.find((s) => s.id === id);

before(async () => {
  cleanup = await freshDatabase();
  setLinePayClient(null);
  await withTx(async (tx) => {
    await upsertOwner(tx, { email: 'owner@example.test', name: '店主', password: 'a-long-password' });
    courses.keyring = await createCourse(sys(tx), CourseInput.parse({ slug: 'keyring', name: '聖誕樹鑰匙圈', priceAmount: 790, published: true }));
    courses.hook = await createCourse(sys(tx), CourseInput.parse({ slug: 'hook', name: '鈎針編織', priceText: 'NT$390~$1200，依作品而定', published: true }));
    courses.hidden = await createCourse(sys(tx), CourseInput.parse({ slug: 'hidden', name: '未公開', published: false }));
  });
  const login = await call(handleAdmin, adminRequest('POST', 'auth/login', { body: { email: 'owner@example.test', password: 'a-long-password' } }), ['auth', 'login']);
  cookie = login.headers.get('set-cookie').split(';')[0];
});
after(async () => { delete process.env.TRUST_PROXY; setLinePayClient(undefined); await cleanup?.(); });

test('several bookings share a session up to its seats; full, then released by a cancellation', async () => {
  const day = taipeiDate(5);
  const s = await session({ kind: 'fixed', courseId: courses.keyring.id, start: `${day}T14:00`, end: `${day}T16:00` });
  assert.equal((await listed(day, s.id)).left, 6);
  memoryOutbox().length = 0;
  const first = await pub('sessions/book', { sessionId: s.id, people: 4, customer: guest(1), lineName: '小雨' });
  assert.equal(first.status, 201);
  assert.equal(first.body.booking.status, 'confirmed');
  assert.equal(first.body.booking.staff, null);
  assert.equal(first.body.booking.people, 4);
  assert.equal(first.body.booking.priceAmount, 3160);
  assert.equal(first.body.booking.priceText, 'NT$790／人');
  const mail = memoryOutbox().find((m) => m.to === 's1@example.test');
  assert.match(mail.text, /人數：4 人/);
  assert.match(mail.text, new RegExp(first.body.manageToken));

  const tooMany = await pub('sessions/book', { sessionId: s.id, people: 3, customer: guest(2) });
  assert.equal(tooMany.status, 409);
  assert.equal(tooMany.body.code, 'SESSION_FULL');
  assert.equal(tooMany.body.left, 2);
  assert.equal((await pub('sessions/book', { sessionId: s.id, people: 2, customer: guest(2) })).status, 201);
  const full = await listed(day, s.id);
  assert.deepEqual([full.state, full.left], ['full', 0]);

  // The existing management code looks up and cancels it, and the seats come back.
  assert.equal((await pub('manage', { token: first.body.manageToken })).body.people, 4);
  assert.equal((await pub('manage/cancel', { token: first.body.manageToken })).body.status, 'cancelled');
  assert.equal((await listed(day, s.id)).left, 4);
});

test('racing for the last seats: never more people than seats', async () => {
  const day = taipeiDate(6);
  const s = await session({ kind: 'fixed', title: '最後一席', start: `${day}T14:00`, end: `${day}T16:00`, reserved: 5 });
  const answers = await Promise.all([11, 12, 13, 14].map((n) => pub('sessions/book', { sessionId: s.id, people: 1, customer: guest(n) })));
  assert.deepEqual(answers.map((a) => a.status).sort(), [201, 409, 409, 409]);
});

test('sessions at the same time share the classroom; one with its own seats may exceed it', async () => {
  const day = taipeiDate(7);
  const a = await session({ kind: 'fixed', title: 'A', start: `${day}T19:30`, end: `${day}T21:00` });
  const b = await session({ kind: 'fixed', title: 'B', start: `${day}T19:30`, end: `${day}T21:00` });
  const later = await session({ kind: 'fixed', title: 'C', start: `${day}T21:00`, end: `${day}T22:00` });
  const big = await session({ kind: 'fixed', title: 'D', start: `${day}T19:30`, end: `${day}T21:00`, capacity: 10 });
  assert.equal((await pub('sessions/book', { sessionId: a.id, people: 5, customer: guest(21) })).status, 201);
  assert.equal((await listed(day, b.id)).left, 1);
  assert.equal((await listed(day, later.id)).left, 6);
  assert.equal((await listed(day, big.id)).left, 5);
  assert.equal((await pub('sessions/book', { sessionId: b.id, people: 2, customer: guest(22) })).body.code, 'SESSION_FULL');
});

test('open sessions: slots, crafts and pieces are validated; seats count per slot', async () => {
  const day = taipeiDate(8);
  const s = await session({
    kind: 'open', title: '手作自由選', start: `${day}T10:00`, end: `${day}T13:00`,
    choices: [{ category: '鉤針編織', courseIds: [courses.keyring.id, courses.hook.id, courses.hidden.id] }, { category: '羊毛氈', courseIds: [] }],
  });
  const seen = await listed(day, s.id);
  assert.deepEqual(seen.slots.map((x) => x.label), ['10:00–11:30', '10:30–12:00', '11:00–12:30', '11:30–13:00']);
  assert.deepEqual(seen.choices[0].works.map((w) => w.name), ['聖誕樹鑰匙圈', '鈎針編織'], 'unpublished courses stay hidden');
  const book = (extra) => pub('sessions/book', { sessionId: s.id, people: 1, customer: guest(31), ...extra });
  assert.equal((await book({})).status, 400);
  assert.equal((await book({ start: seen.slots[0].start, category: '不存在' })).status, 400);
  assert.equal((await book({ start: seen.slots[0].start, category: '鉤針編織' })).status, 400);
  assert.equal((await book({ start: seen.slots[0].start, category: '鉤針編織', courseId: courses.hidden.id })).status, 400);
  const done = await book({ start: seen.slots[0].start, category: '鉤針編織', courseId: courses.hook.id, people: 6 });
  assert.equal(done.status, 201);
  assert.equal(done.body.booking.serviceName, '手作自由選｜鈎針編織');
  assert.equal(done.body.booking.priceText, 'NT$390~$1200，依作品而定');
  assert.equal(done.body.booking.endLocal, `${day}T11:30`);
  assert.deepEqual((await listed(day, s.id)).slots.map((x) => x.left), [0, 0, 0, 6]);
  assert.equal((await book({ start: seen.slots[3].start, category: '羊毛氈' })).status, 201);
});

test('markets, past and too-soon sessions are closed; email is required online', async () => {
  const day = taipeiDate(9);
  const market = await session({ kind: 'market', title: '市集擺攤', start: `${day}T10:00`, end: `${day}T17:00` });
  assert.equal((await pub('sessions/book', { sessionId: market.id, people: 1, customer: guest(41) })).status, 400);
  const past = await session({ kind: 'fixed', title: '昨天', start: `${taipeiDate(-1)}T10:00`, end: `${taipeiDate(-1)}T11:00` });
  assert.equal((await pub('sessions/book', { sessionId: past.id, people: 1, customer: guest(41) })).body.code, 'SESSION_CLOSED');
  const s = await session({ kind: 'fixed', title: '需要 Email', start: `${day}T18:00`, end: `${day}T19:00` });
  assert.equal((await pub('sessions/book', { sessionId: s.id, people: 1, customer: { name: '無信箱', phone: '0912345678' } })).status, 400);
  assert.equal((await pub('sessions/book', { sessionId: s.id, people: 0, customer: guest(41) })).status, 400);
});

test('admin: create, protect booked times, add people beyond the seats, cancel with emails', async () => {
  const day = taipeiDate(10);
  const input = { kind: 'fixed', courseId: courses.keyring.id, start: `${day}T10:00`, end: `${day}T12:00`, note: '內部備註' };
  const created = await admin('POST', 'sessions', input);
  assert.equal(created.status, 201);
  const id = created.body.id;
  assert.ok(!JSON.stringify((await pub(`sessions?from=${day}&to=${day}`)).body).includes('內部備註'), 'the note is never public');
  await pub('sessions/book', { sessionId: id, people: 6, customer: guest(51), lineName: '阿雨' });
  const moved = await admin('PUT', `sessions/${id}`, { ...input, start: `${day}T11:00`, end: `${day}T13:00` });
  assert.equal(moved.body.code, 'SESSION_HAS_BOOKINGS');
  assert.equal((await admin('PUT', `sessions/${id}`, { ...input, featured: true })).body.featured, true);
  const extra = { people: 1, customer: { name: '現場報名', phone: '0911222333' } };
  assert.equal((await admin('POST', `sessions/${id}/bookings`, extra)).body.code, 'SESSION_FULL');
  const over = await admin('POST', `sessions/${id}/bookings`, { ...extra, allowOverbook: true });
  assert.equal(over.status, 201);
  assert.equal(over.body.booked, 7);
  const booking = over.body.bookings.find((b) => b.lineName === '阿雨');
  assert.equal((await admin('POST', `bookings/${booking.id}/reschedule`, { start: `${day}T15:00` })).body.code, 'SESSION_BOOKING');
  assert.equal((await admin('DELETE', `sessions/${id}`)).body.code, 'IN_USE');
  memoryOutbox().length = 0;
  assert.equal((await admin('POST', `sessions/${id}/cancel`, {})).body.status, 'cancelled');
  assert.ok(memoryOutbox().some((m) => m.to === 's51@example.test' && m.subject.startsWith('預約已取消')));
  assert.equal(await listed(day, id), undefined);
});

test('site content: defaults, validation and no lost updates', async () => {
  const empty = await admin('GET', 'site');
  assert.equal(empty.body.value.seasonal, 'none');
  assert.equal(empty.body.updatedAt, null);
  const value = { ...empty.body.value, seasonal: 'christmas', links: { ...empty.body.value.links, shop: 'https://shop.example.test/a' } };
  const saved = await admin('PUT', 'site', { value, updatedAt: null });
  assert.equal(saved.status, 200);
  assert.equal((await admin('PUT', 'site', { value, updatedAt: null })).body.code, 'SITE_CHANGED');
  for (const bad of ['javascript:alert(1)', 'http://plain.example.test', '//evil.example']) {
    const hero = [{ title: 'x', link: bad }];
    assert.equal((await admin('PUT', 'site', { value: { ...value, hero }, updatedAt: saved.body.updatedAt })).status, 400, bad);
  }
});
