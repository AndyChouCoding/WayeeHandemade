import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { eq } from 'drizzle-orm';
import { withTx } from '../../src/server/db/client.ts';
import { payments } from '../../src/server/db/schema.ts';
import { upsertOwner, addMember } from '../../src/server/auth/accounts.ts';
import { createService, createStaff } from '../../src/server/catalog.ts';
import { setWorkingHours } from '../../src/server/schedules.ts';
import { updateSettings } from '../../src/server/studio.ts';
import { memoryOutbox } from '../../src/server/mail/mailer.ts';
import { handleAdmin } from '../../src/server/routes/admin.ts';
import { handlePublicBooking } from '../../src/server/routes/public.ts';
import { runMaintenance } from '../../src/server/maintenance.ts';
import { setLinePayClient } from '../../src/server/payments/config.ts';
import { MockLinePay } from '../../src/server/payments/mock-linepay.ts';
import { adminRequest, call, freshDatabase, origin, publicRequest, taipeiDate } from './helpers.mjs';

/*
 * LINE Pay booking payments against a real database, with the in-process mock LINE Pay.
 */

let cleanup;
let paid;
let free;
let person;
let mock;
let ipCounter = 0;
const sys = (tx) => ({ tx, userId: null });
// A fresh client address per call keeps the per-IP booking limit out of the way.
const pub = (path, body, headers = {}) => call(handlePublicBooking, publicRequest(path, body, { 'x-forwarded-for': `203.0.113.${(ipCounter += 1) % 250}`, ...headers }), path.split('?')[0].split('/'));
const admin = (method, path, options) => call(handleAdmin, adminRequest(method, path, options), path.split('?')[0].split('/'));
const cookieOf = (res) => res.headers.get('set-cookie')?.split(';')[0];
const paymentOf = async (bookingId) => (await withTx((tx) => tx.select().from(payments).where(eq(payments.bookingId, bookingId))))[0];
const slots = async (serviceId, day) => (await pub(`availability?serviceId=${serviceId}&from=${day}&to=${day}`)).body.slots;
const confirmedCalls = () => mock.calls.filter((c) => c.kind === 'confirm').length;

async function book(day, index = 0, service = paid) {
  const slot = (await slots(service.id, day))[index];
  const res = await pub('bookings', { serviceId: service.id, start: slot.start, customer: { name: '付款顧客', email: `pay${ipCounter}@example.test` } });
  return { res, slot, cookie: cookieOf(res) };
}

/** What LINE Pay does after the customer approves (or cancels): the browser opens our redirect URL. */
async function returnFromLinePay(res, approve = true) {
  const transactionId = [...mock.transactions.entries()].find(([, t]) => t.orderId === res.body.payment.orderId)[0];
  const next = new URL(mock.decide(transactionId, approve));
  const redirect = await call(handlePublicBooking, new Request(next, { headers: { host: '127.0.0.1:3001' } }), next.pathname.split('/api/booking/')[1].split('/'));
  return { redirect, transactionId };
}

before(async () => {
  cleanup = await freshDatabase();
  process.env.SITE_URL = origin;
  process.env.TRUST_PROXY = 'true';
  await withTx(async (tx) => {
    paid = await createService(sys(tx), { name: '羊毛氈體驗', durationMin: 60, priceAmount: 800 });
    free = await createService(sys(tx), { name: '免費諮詢', durationMin: 30, priceAmount: 0 });
    person = await createStaff(sys(tx), { displayName: '老師 A', serviceIds: [paid.id, free.id] });
    await setWorkingHours(sys(tx), person.id, { hours: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, start: '09:00', end: '18:00' })) });
    await updateSettings(sys(tx), { bookingAdminNotificationsEnabled: true, bookingAdminNotificationEmail: 'studio@example.test' });
    await upsertOwner(tx, { email: 'owner@example.test', name: 'Owner', password: 'owner-pass-1' });
  });
});
beforeEach(() => {
  mock = new MockLinePay((id) => `${origin}/api/booking/payment/linepay/mock?transactionId=${id}`);
  setLinePayClient(mock);
  memoryOutbox().length = 0;
});
after(async () => {
  setLinePayClient(undefined);
  delete process.env.TRUST_PROXY;
  await cleanup?.();
});

test('a priced booking is held, paid on LINE Pay, confirmed once and emailed with its code', async () => {
  const studio = await pub('studio');
  assert.equal(studio.body.onlinePayment, true);
  const day = taipeiDate(3);
  const { res, slot, cookie } = await book(day);
  assert.equal(res.status, 201);
  assert.equal(res.body.booking.status, 'awaiting_payment');
  assert.equal(res.body.booking.paymentStatus, 'unpaid');
  assert.equal(res.body.manageToken, undefined, 'the code is not handed out before payment');
  assert.match(res.body.payment.paymentUrl, /\/api\/booking\/payment\/linepay\/mock\?transactionId=\d{19}$/);
  assert.match(res.headers.get('set-cookie'), /HttpOnly; SameSite=Lax/);
  assert.match(res.headers.get('set-cookie'), /Path=\/api\/booking/);
  assert.deepEqual(mock.calls.map((c) => [c.kind, c.amount]), [['request', 800]]);
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(memoryOutbox().length, 0, 'no email while payment is due');
  // The held time is not offered and cannot be booked twice.
  assert.ok(!(await slots(paid.id, day)).some((s) => s.start === slot.start));

  const { redirect, transactionId } = await returnFromLinePay(res);
  assert.equal(redirect.status, 303);
  assert.equal(redirect.headers.get('location'), `/booking/payment?order=${encodeURIComponent(res.body.payment.orderId)}`);
  const payment = await paymentOf(res.body.booking.id);
  assert.equal(payment.status, 'paid');
  assert.equal(payment.transactionId, transactionId, '19-digit id stored exactly');
  assert.equal(payment.manageTokenEncrypted, null);
  assert.equal(confirmedCalls(), 1);

  const customerMail = memoryOutbox().find((m) => m.to.startsWith('pay'));
  assert.ok(customerMail, 'confirmation email after payment');
  const studioMail = memoryOutbox().find((m) => m.to === 'studio@example.test');
  assert.match(studioMail.subject, /新預約/);
  assert.match(studioMail.text, /已透過 LINE Pay 付款 NT\$800/);

  // The result page: this browser (receipt cookie) gets the booking and code; others only the state.
  const mine = await pub('payment/result', { orderId: res.body.payment.orderId }, { cookie });
  assert.equal(mine.body.state, 'paid');
  assert.equal(mine.body.booking.status, 'confirmed');
  assert.equal(mine.body.booking.paymentStatus, 'paid');
  assert.equal(mine.body.manageToken.length, 43);
  assert.ok(customerMail.text.includes(mine.body.manageToken));
  const theirs = await pub('payment/result', { orderId: res.body.payment.orderId });
  assert.deepEqual(theirs.body, { state: 'paid' });
  assert.equal((await pub('payment/result', { orderId: 'WYunknownorder1234567' })).status, 404);

  // Opening the confirm URL again captures nothing more and sends nothing more.
  const count = memoryOutbox().length;
  const again = new URL(`${origin}/api/booking/payment/linepay/confirm?transactionId=${transactionId}&orderId=${res.body.payment.orderId}`);
  assert.equal((await call(handlePublicBooking, new Request(again, { headers: { host: '127.0.0.1:3001' } }), ['payment', 'linepay', 'confirm'])).status, 303);
  assert.equal(confirmedCalls(), 1);
  assert.equal(memoryOutbox().length, count);
  const managed = await pub('manage', { token: mine.body.manageToken });
  assert.equal(managed.body.paymentStatus, 'paid');
});

test('the confirm URL acts only on its own transaction and the stored amount', async () => {
  const { res } = await book(taipeiDate(4));
  const wrong = new URL(`${origin}/api/booking/payment/linepay/confirm?transactionId=1234567890123456789&orderId=${res.body.payment.orderId}&amount=1`);
  const r = await call(handlePublicBooking, new Request(wrong, { headers: { host: '127.0.0.1:3001' } }), ['payment', 'linepay', 'confirm']);
  assert.equal(r.status, 303);
  assert.equal(confirmedCalls(), 0);
  assert.equal((await paymentOf(res.body.booking.id)).status, 'requested');
  await returnFromLinePay(res);
  assert.deepEqual(mock.calls.filter((c) => c.kind === 'confirm').map((c) => c.amount), [800]);
});

test('cancelling on LINE Pay releases the time without emails', async () => {
  const day = taipeiDate(5);
  const { res, slot } = await book(day);
  const { redirect } = await returnFromLinePay(res, false);
  assert.equal(redirect.status, 303);
  assert.equal((await paymentOf(res.body.booking.id)).status, 'cancelled');
  assert.ok((await slots(paid.id, day)).some((s) => s.start === slot.start), 'time offered again');
  assert.equal(memoryOutbox().length, 0);
  assert.equal((await pub('payment/result', { orderId: res.body.payment.orderId })).body.state, 'cancelled');
});

test('an unpaid hold expires; a late approval is not captured', async () => {
  const day = taipeiDate(6);
  const { res, slot } = await book(day);
  await withTx((tx) => tx.update(payments).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(payments.bookingId, res.body.booking.id)));
  assert.ok((await slots(paid.id, day)).some((s) => s.start === slot.start), 'expired hold released by the availability read');
  assert.equal((await paymentOf(res.body.booking.id)).status, 'expired');
  await returnFromLinePay(res);
  assert.equal(confirmedCalls(), 0, 'nothing captured after the hold ended');
  assert.equal((await pub('payment/result', { orderId: res.body.payment.orderId })).body.state, 'expired');
});

test('a declined confirm fails the payment and releases the booking', async () => {
  const { res } = await book(taipeiDate(7));
  mock.failNext('confirm', 'declined');
  await returnFromLinePay(res);
  const payment = await paymentOf(res.body.booking.id);
  assert.equal(payment.status, 'failed');
  assert.equal(payment.failureCode, '1150');
  assert.equal((await pub('payment/result', { orderId: res.body.payment.orderId })).body.state, 'failed');
});

test('a lost confirm answer is reconciled through the Check API, inline or by the sweep', async () => {
  const { res } = await book(taipeiDate(8));
  mock.failNext('confirm', 'unknown');
  await returnFromLinePay(res);
  assert.equal((await paymentOf(res.body.booking.id)).status, 'paid', 'Check said completed');
  assert.equal(confirmedCalls(), 1, 'never confirmed twice');

  // Confirm and Check both unanswered: left processing, then the cron sweep settles it.
  const second = await book(taipeiDate(8), 3);
  mock.failNext('confirm', 'unknown');
  mock.failNext('check', 'unknown');
  await returnFromLinePay(second.res);
  assert.equal((await paymentOf(second.res.body.booking.id)).status, 'requested');
  assert.equal((await pub('payment/result', { orderId: second.res.body.payment.orderId })).body.state, 'processing');
  await withTx((tx) => tx.update(payments).set({ confirmAttemptedAt: new Date(Date.now() - 5 * 60_000), expiresAt: new Date(Date.now() - 1000) }).where(eq(payments.bookingId, second.res.body.booking.id)));
  const swept = await runMaintenance();
  assert.equal(swept.paymentsReconciled, 1);
  assert.equal(swept.paymentHoldsExpired, 0, 'an attempted confirm is never expired blindly');
  assert.equal((await paymentOf(second.res.body.booking.id)).status, 'paid');
});

test('LINE Pay refusing the request books nothing', async () => {
  const day = taipeiDate(9);
  const before = (await slots(paid.id, day)).length;
  mock.failNext('request', 'declined');
  const { res } = await book(day);
  assert.equal(res.status, 502);
  assert.equal(res.body.code, 'PAYMENT_UNAVAILABLE');
  assert.equal((await slots(paid.id, day)).length, before);
});

test('free services and payments turned off keep the old flow', async () => {
  const freeBooking = await book(taipeiDate(10), 0, free);
  assert.equal(freeBooking.res.body.booking.status, 'confirmed');
  assert.equal(freeBooking.res.body.booking.paymentStatus, null);
  assert.equal(freeBooking.res.body.manageToken.length, 43);
  setLinePayClient(null);
  const unpaid = await book(taipeiDate(10), 4);
  assert.equal(unpaid.res.body.booking.status, 'confirmed');
  assert.equal(unpaid.res.body.payment, undefined);
  assert.equal((await pub('studio')).body.onlinePayment, false);
});

test('a cancelled paid booking waits for the studio: partial refund, limits, close, permissions', async () => {
  const { res, cookie } = await book(taipeiDate(11));
  await returnFromLinePay(res);
  const { manageToken } = (await pub('payment/result', { orderId: res.body.payment.orderId }, { cookie })).body;
  memoryOutbox().length = 0;
  const cancelled = await pub('manage/cancel', { token: manageToken });
  assert.equal(cancelled.body.status, 'cancelled');
  assert.equal(cancelled.body.paymentStatus, 'paid');
  const studioMail = memoryOutbox().find((m) => m.to === 'studio@example.test');
  assert.match(studioMail.text, /請至後台預約詳情決定是否退款/);

  const login = await admin('POST', 'auth/login', { body: { email: 'owner@example.test', password: 'owner-pass-1' } });
  const owner = cookieOf(login);
  const pending = await admin('GET', 'payments/refund-pending', { cookie: owner });
  assert.deepEqual(pending.body.map((p) => [p.bookingId, p.refundableAmount]), [[res.body.booking.id, 800]]);

  const id = res.body.booking.id;
  const tooMuch = await admin('POST', `bookings/${id}/refund`, { cookie: owner, body: { amount: 801 } });
  assert.equal(tooMuch.status, 409);
  assert.equal(tooMuch.body.code, 'REFUND_TOO_LARGE');
  const part = await admin('POST', `bookings/${id}/refund`, { cookie: owner, body: { amount: 300, reason: '扣手續費' } });
  assert.equal(part.status, 200, JSON.stringify(part.body));
  assert.equal(part.body.payment.refundedAmount, 300);
  assert.equal(part.body.payment.refundableAmount, 500);
  assert.equal(part.body.payment.refunds[0].reason, '扣手續費');
  assert.equal((await pub('manage', { token: manageToken })).status, 200);

  mock.failNext('refund', 'unknown');
  const lost = await admin('POST', `bookings/${id}/refund`, { cookie: owner, body: { amount: 100 } });
  assert.equal(lost.body.code, 'REFUND_UNKNOWN');
  assert.equal((await paymentOf(id)).refundedAmount, 300, 'nothing recorded for an unknown answer');

  // An editor may change bookings but not move money.
  await withTx((tx) => addMember({ tx, userId: null }, { role: 'owner' }, { email: 'editor@example.test', name: 'Editor', role: 'editor', password: 'editor-pass-1' }));
  const editor = cookieOf(await admin('POST', 'auth/login', { body: { email: 'editor@example.test', password: 'editor-pass-1' } }));
  assert.equal((await admin('POST', `bookings/${id}/refund`, { cookie: editor, body: { amount: 100 } })).status, 403);

  const closed = await admin('POST', `bookings/${id}/refund/close`, { cookie: owner, body: { reason: '逾期取消' } });
  assert.ok(closed.body.payment.refundClosedAt);
  assert.equal(closed.body.payment.refundPending, false);
  assert.deepEqual((await admin('GET', 'payments/refund-pending', { cookie: owner })).body, []);
  const logs = await admin('GET', 'audit-logs', { cookie: owner });
  assert.ok(logs.body.some((l) => l.action === 'payment.refunded' && l.metadata.amount === 300));
  assert.ok(logs.body.some((l) => l.action === 'payment.refund_closed'));
});
