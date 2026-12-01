import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { withTx } from '../../src/server/db/client.ts';
import { upsertOwner } from '../../src/server/auth/accounts.ts';
import { memoryOutbox } from '../../src/server/mail/mailer.ts';
import { handleAdmin } from '../../src/server/routes/admin.ts';
import { handlePublicBooking } from '../../src/server/routes/public.ts';
import { adminRequest, call, freshDatabase, publicRequest, taipeiDate } from './helpers.mjs';

let cleanup;
const env = { SITE_URL: 'https://wayee.example' };
const admin = (method, path, options) => call((r, s, d) => handleAdmin(r, s, d, env), adminRequest(method, path, options), path.split('?')[0].split('/'));
const cookieOf = (res) => res.headers.get('set-cookie')?.split(';')[0];
async function login(email, password) {
  const res = await admin('POST', 'auth/login', { body: { email, password } });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return cookieOf(res);
}

before(async () => {
  cleanup = await freshDatabase();
  await withTx((tx) => upsertOwner(tx, { email: 'owner@example.test', name: 'Owner', password: 'owner-pass-1' }));
});
after(async () => cleanup?.());

test('sign-in sets an HttpOnly cookie; requests need the admin header and a session', async () => {
  const bad = await admin('POST', 'auth/login', { body: { email: 'owner@example.test', password: 'wrong-pass' } });
  assert.equal(bad.status, 401);
  const res = await admin('POST', 'auth/login', { body: { email: 'OWNER@example.test', password: 'owner-pass-1' } });
  const setCookie = res.headers.get('set-cookie');
  assert.match(setCookie, /HttpOnly/);
  assert.match(setCookie, /SameSite=Strict/);
  assert.match(setCookie, /Path=\/api\/admin/);
  const cookie = cookieOf(res);
  const me = await admin('GET', 'auth/me', { cookie });
  assert.equal(me.body.role, 'owner');
  assert.equal(me.body.studio.name, '微雨漫作');
  assert.equal((await admin('GET', 'auth/me')).status, 401);
  const noHeader = await call(handleAdmin, new Request('http://127.0.0.1:3001/api/admin/auth/me', { headers: { host: '127.0.0.1:3001', cookie } }), ['auth', 'me']);
  assert.equal(noHeader.status, 403);
  const cross = await admin('GET', 'auth/me', { cookie, headers: { origin: 'https://evil.example' } });
  assert.equal(cross.status, 403);
  await admin('POST', 'auth/logout', { cookie });
  assert.equal((await admin('GET', 'auth/me', { cookie })).status, 401);
});

test('repeated failures are throttled', async () => {
  let last;
  for (let i = 0; i < 6; i += 1) last = await admin('POST', 'auth/login', { body: { email: 'victim@example.test', password: 'nope-nope' } });
  assert.equal(last.status, 429);
});

test('roles: an owner adds a viewer, who can read but not write', async () => {
  const owner = await login('owner@example.test', 'owner-pass-1');
  const added = await admin('POST', 'members', { cookie: owner, body: { email: 'viewer@example.test', name: 'V', role: 'viewer', password: 'viewer-pass-1' } });
  assert.equal(added.status, 201);
  const viewer = await login('viewer@example.test', 'viewer-pass-1');
  assert.equal((await admin('GET', 'services', { cookie: viewer })).status, 200);
  assert.equal((await admin('POST', 'services', { cookie: viewer, body: { name: 'x', durationMin: 30 } })).status, 403);
  assert.equal((await admin('GET', 'audit-logs', { cookie: viewer })).status, 403);
  assert.equal((await admin('PATCH', `members/${added.body.id}`, { cookie: viewer, body: { role: 'admin' } })).status, 403);
  const members = await admin('GET', 'members', { cookie: owner });
  const ownerRow = members.body.find((m) => m.role === 'owner');
  assert.equal((await admin('DELETE', `members/${ownerRow.id}`, { cookie: owner })).status, 403, 'nobody removes themself');
});

test('admin booking flow: services, staff, hours, booking, status, history and audit', async () => {
  const cookie = await login('owner@example.test', 'owner-pass-1');
  const service = (await admin('POST', 'services', { cookie, body: { name: '金工戒指', durationMin: 90, priceAmount: 1800 } })).body;
  assert.equal(service.currency, 'TWD');
  const staff = (await admin('POST', 'staff', { cookie, body: { displayName: '老師 B', serviceIds: [service.id] } })).body;
  const hours = await admin('PUT', `staff/${staff.id}/working-hours`, { cookie, body: { hours: [{ weekday: 1, start: '10:00', end: '12:00' }, { weekday: 1, start: '11:00', end: '13:00' }] } });
  assert.equal(hours.status, 400, 'overlapping intervals');
  const day = taipeiDate(2);
  const created = await admin('POST', 'bookings', { cookie, body: { serviceId: service.id, staffId: staff.id, start: `${day}T10:00`, customer: { name: '陳小姐', phone: '0911222333' } } });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const clash = await admin('POST', 'bookings', { cookie, body: { serviceId: service.id, staffId: staff.id, start: `${day}T11:00`, customer: { name: '別人', phone: '0911000111' } } });
  assert.equal(clash.body.code, 'BOOKING_CONFLICT');
  const done = await admin('POST', `bookings/${created.body.id}/status`, { cookie, body: { status: 'cancelled', reason: '來電取消' } });
  assert.equal(done.body.status, 'cancelled');
  assert.deepEqual(done.body.events.map((e) => e.type), ['created', 'status_changed']);
  const invalid = await admin('POST', `bookings/${created.body.id}/status`, { cookie, body: { status: 'confirmed' } });
  assert.equal(invalid.body.code, 'INVALID_STATUS_CHANGE');
  const list = await admin('GET', `bookings?from=${day}&to=${day}`, { cookie });
  assert.equal(list.body.length, 1);
  const customers = await admin('GET', 'customers?q=0911', { cookie });
  // The conflicting booking rolled back as a whole, including the customer it would have created.
  assert.equal(customers.body.total, 1);
  const logs = await admin('GET', 'audit-logs', { cookie });
  assert.ok(logs.body.some((l) => l.action === 'booking.status_changed'));
});

test('content: draft, publish, then visible to the storefront query', async () => {
  const cookie = await login('owner@example.test', 'owner-pass-1');
  const post = await admin('POST', 'content/posts', { cookie, body: { title: '雨天的陶', slug: 'rainy-clay', body: '# 內文' } });
  assert.equal(post.status, 201);
  assert.equal(post.body.status, 'draft');
  const { listContent } = await import('../../src/server/content.ts');
  assert.equal((await withTx((tx) => listContent(tx, 'posts', true))).length, 0);
  await admin('PUT', `content/posts/${post.body.id}/status`, { cookie, body: { status: 'published' } });
  const published = await withTx((tx) => listContent(tx, 'posts', true));
  assert.equal(published[0].slug, 'rainy-clay');
  const long = await admin('POST', 'content/posts', { cookie, body: { title: '長文', slug: 'long-post', body: '雨'.repeat(50_000) } });
  assert.equal(long.status, 201, 'a maximum-length Chinese article fits the request limit');
  const badImage = await admin('POST', 'content/posts', { cookie, body: { title: 't', slug: 'x', imageIds: ['00000000-0000-4000-8000-000000000000'] } });
  assert.equal(badImage.status, 400);
});

test('image upload checks the file signature and stores it', async () => {
  const cookie = await login('owner@example.test', 'owner-pass-1');
  process.env.LOCAL_UPLOAD_DIR = (await import('node:os')).tmpdir() + '/wayee-it-uploads';
  const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]);
  const form = (bytes, type) => { const f = new FormData(); f.append('file', new Blob([bytes], { type }), 'a'); return f; };
  const send = async (f) => {
    const request = new Request('http://127.0.0.1:3001/api/admin/content/images', { method: 'POST', headers: { host: '127.0.0.1:3001', 'x-admin-client': 'web', cookie }, body: f });
    return call((r, s, d) => handleAdmin(r, s, d, env), request, ['content', 'images']);
  };
  const ok = await send(form(png, 'image/png'));
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  assert.match(ok.body.url, /^\/api\/media\/[0-9a-f-]{36}\.png$/);
  const fake = await send(form(new Uint8Array([1, 2, 3, 4]), 'image/png'));
  assert.equal(fake.status, 400);
});

test('password reset: link by email, one use, signs out everywhere', async () => {
  const old = await login('owner@example.test', 'owner-pass-1');
  memoryOutbox().length = 0;
  const forgot = await admin('POST', 'auth/password/forgot', { body: { email: 'owner@example.test' } });
  assert.equal(forgot.status, 204);
  assert.equal((await admin('POST', 'auth/password/forgot', { body: { email: 'none@example.test' } })).status, 204);
  assert.equal(memoryOutbox().length, 1);
  const token = /#token=([A-Za-z0-9_-]{43})/.exec(memoryOutbox()[0].text)[1];
  assert.match(memoryOutbox()[0].text, /^https:\/\/wayee\.example\/admin\/reset-password#token=/m);
  assert.equal((await admin('POST', 'auth/password/reset', { body: { token, password: 'new-owner-pass' } })).status, 204);
  assert.equal((await admin('POST', 'auth/password/reset', { body: { token, password: 'again-pass-1' } })).status, 400);
  assert.equal((await admin('GET', 'auth/me', { cookie: old })).status, 401);
  await login('owner@example.test', 'new-owner-pass');
});

test('storefront still books against admin-created data', async () => {
  const res = await call(handlePublicBooking, publicRequest('services'), ['services']);
  const ring = res.body.find((s) => s.name === '金工戒指');
  assert.ok(ring);
  assert.equal(ring.imageUrl, null, 'no photo uploaded yet');
});

test('a service photo uploaded in the admin reaches the public catalog (latest wins)', async () => {
  const cookie = await login('owner@example.test', 'new-owner-pass');
  const { body: list } = await call(handlePublicBooking, publicRequest('services'), ['services']);
  const ring = list.find((s) => s.name === '金工戒指');
  const jpeg = new Uint8Array([255, 216, 255, 224, 0, 16]);
  const uploadPhoto = async () => {
    const form = new FormData();
    form.append('file', new Blob([jpeg], { type: 'image/jpeg' }), 'ring.jpg');
    const request = new Request(`http://127.0.0.1:3001/api/admin/services/${ring.id}/image`, { method: 'POST', headers: { host: '127.0.0.1:3001', 'x-admin-client': 'web', cookie }, body: form });
    const res = await call((r, s, d) => handleAdmin(r, s, d, env), request, ['services', ring.id, 'image']);
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return res.body;
  };
  await uploadPhoto();
  const latest = await uploadPhoto();
  const { body: after } = await call(handlePublicBooking, publicRequest('services'), ['services']);
  assert.equal(after.find((s) => s.id === ring.id).imageUrl, latest.url);
});
