import { withTx } from '../db/client.ts';
import { assertSameOrigin, clientIp, errorResponse, json, readJson } from '../http.ts';
import { deliverDue } from '../notifications.ts';
import {
  bookPublic, CancelPublicBooking, cancelWithToken, CreatePublicBooking, ManageBooking, manageBooking,
  publicAvailability, publicServices, publicStaff, PublicStaffQuery, publicStudio,
} from '../public-booking.ts';
import { AvailabilityQuery } from '../availability.ts';
import { consumeRateLimit } from '../rate-limit.ts';
import { notFound } from '../errors.ts';
import { cancelRecoveredBooking, invalidCode, listRecovered, RecoveryCancel, RecoveryRequest, RecoverySession, RecoveryVerify, requestRecovery, sendRecoveryCode, verifyRecovery } from '../recovery.ts';
import type { Deferred } from './router.ts';
import { linePayConfig } from '../payments/config.ts';
import { mockLinePay } from '../payments/mock-linepay.ts';
import { paymentResult } from '../payments/result.ts';
import { cancelFromRedirect, confirmFromRedirect, OrderId, TransactionId } from '../payments/service.ts';
import { BookSession, bookSession, publicSessions, SessionRange } from '../sessions.ts';
import { z } from 'zod';

/*
 * /api/booking/* — the storefront's public booking API. Same paths, query parameters and answers
 * as the former proxy to AndyStudio's /public/:slug API, so the booking UI is unchanged.
 */

type Body = Record<string, unknown>;
type Handler = (input: { query: URLSearchParams; body: Body; ip: string; defer: (task: Deferred) => void; request: Request }) => Promise<unknown>;
/** Where LINE Pay's redirects end: the storefront's payment result page. */
const resultPage = (orderId?: string) => new Response(null, {
  status: 303,
  headers: { Location: orderId ? `/booking/payment?order=${encodeURIComponent(orderId)}` : '/booking/payment', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' },
});
const PaymentResultBody = z.object({ orderId: OrderId });

/** The mock LINE Pay page (LINE_PAY_ENV=mock, development only). */
function mockPage(query: URLSearchParams): Response {
  let config;
  try { config = linePayConfig(); } catch { config = null; }
  if (process.env.LINE_PAY_ENV !== 'mock' || process.env.NODE_ENV === 'production' || !config) return json({ code: 'NOT_FOUND' }, 404);
  const transactionId = TransactionId.safeParse(query.get('transactionId'));
  if (!transactionId.success) return json({ code: 'NOT_FOUND' }, 404);
  const action = query.get('action');
  if (action === 'approve' || action === 'cancel') {
    const next = mockLinePay().decide(transactionId.data, action === 'approve');
    return next ? new Response(null, { status: 303, headers: { Location: next } }) : json({ code: 'NOT_FOUND' }, 404);
  }
  const t = mockLinePay().transactions.get(transactionId.data);
  if (!t) return json({ code: 'NOT_FOUND' }, 404);
  const link = (a: string, label: string) => `<a href="?transactionId=${transactionId.data}&amp;action=${a}" style="display:block;margin:12px 0">${label}</a>`;
  return new Response(`<!doctype html><meta charset="utf-8"><title>LINE Pay（模擬）</title><main style="font-family:sans-serif;max-width:360px;margin:40px auto"><h1>LINE Pay（模擬）</h1><p>開發用模擬付款頁，不會真的扣款。</p><p>金額：NT$${t.amount}</p>${link('approve', '確認付款')}${link('cancel', '取消付款')}</main>`, {
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

const routes: Record<string, { method: 'GET' | 'POST'; query: string[]; lenient?: boolean; handler: Handler }> = {
  studio: { method: 'GET', query: [], handler: () => withTx(publicStudio) },
  services: { method: 'GET', query: [], handler: () => withTx(publicServices) },
  staff: {
    method: 'GET', query: ['serviceId'],
    handler: ({ query }) => withTx((tx) => publicStaff(tx, PublicStaffQuery.parse(Object.fromEntries(query)).serviceId)),
  },
  availability: {
    method: 'GET', query: ['serviceId', 'staffId', 'from', 'to'],
    handler: ({ query }) => withTx((tx) => publicAvailability(tx, AvailabilityQuery.parse(Object.fromEntries(query)))),
  },
  bookings: {
    method: 'POST', query: [],
    async handler({ body, ip, defer }) {
      await consumeRateLimit('booking', ip);
      const input = CreatePublicBooking.parse(body);
      const { cookie, ...created } = await withTx((tx) => bookPublic({ tx, userId: null }, input));
      defer(async () => void (await deliverDue()));
      return json(created, 201, cookie ? { 'Set-Cookie': cookie } : {});
    },
  },
  // Class sessions with their seats, and booking seats in one.
  sessions: {
    method: 'GET', query: ['from', 'to'],
    handler: ({ query }) => withTx((tx) => publicSessions(tx, SessionRange.parse(Object.fromEntries(query)))),
  },
  'sessions/book': {
    method: 'POST', query: [],
    async handler({ body, ip, defer }) {
      await consumeRateLimit('booking', ip);
      const input = BookSession.parse(body);
      const { cookie, ...created } = await withTx((tx) => bookSession({ tx, userId: null }, input));
      defer(async () => void (await deliverDue()));
      return json(created, 201, cookie ? { 'Set-Cookie': cookie } : {});
    },
  },
  manage: {
    method: 'POST', query: [],
    async handler({ body, ip }) {
      await consumeRateLimit('manage', ip);
      const { token } = ManageBooking.parse(body);
      return withTx((tx) => manageBooking(tx, token));
    },
  },
  'manage/cancel': {
    method: 'POST', query: [],
    async handler({ body, ip, defer }) {
      await consumeRateLimit('manage', ip);
      const { token, reason } = CancelPublicBooking.parse(body);
      const result = await withTx((tx) => cancelWithToken({ tx, userId: null }, token, reason));
      defer(async () => void (await deliverDue()));
      return result;
    },
  },
  // LINE Pay sends the customer here after approving (it appends transactionId and orderId).
  'payment/linepay/confirm': {
    // Not rate limited: a refused redirect would leave an approved payment uncaptured. It acts only
    // on an existing, unguessable order id with its own transaction id, and only once.
    method: 'GET', query: [], lenient: true,
    async handler({ query, defer }) {
      const orderId = OrderId.safeParse(query.get('orderId'));
      const transactionId = TransactionId.safeParse(query.get('transactionId'));
      if (!orderId.success || !transactionId.success) return resultPage();
      await confirmFromRedirect(orderId.data, transactionId.data);
      defer(async () => void (await deliverDue()));
      return resultPage(orderId.data);
    },
  },
  // …or here after cancelling on LINE Pay.
  'payment/linepay/cancel': {
    method: 'GET', query: [], lenient: true,
    async handler({ query }) {
      const orderId = OrderId.safeParse(query.get('orderId'));
      if (!orderId.success) return resultPage();
      await cancelFromRedirect(orderId.data);
      return resultPage(orderId.data);
    },
  },
  'payment/linepay/mock': { method: 'GET', query: [], lenient: true, handler: async ({ query }) => mockPage(query) },
  'payment/result': {
    method: 'POST', query: [],
    async handler({ body, ip, request }) {
      await consumeRateLimit('manage', ip);
      const { orderId } = PaymentResultBody.parse(body);
      const result = await paymentResult(request, orderId);
      if (!result) throw notFound();
      return result;
    },
  },
  'recovery/request': {
    method: 'POST', query: [],
    async handler({ body, ip, defer }) {
      await consumeRateLimit('recovery', ip);
      const input = RecoveryRequest.parse(body);
      const challenge = await withTx((tx) => requestRecovery(tx, input));
      defer(() => sendRecoveryCode(challenge.challengeId));
      return challenge;
    },
  },
  'recovery/verify': {
    method: 'POST', query: [],
    async handler({ body, ip }) {
      await consumeRateLimit('recovery', ip);
      const input = RecoveryVerify.parse(body);
      const result = await withTx((tx) => verifyRecovery(tx, input));
      if (!result) throw invalidCode();
      return result;
    },
  },
  'recovery/bookings': {
    method: 'POST', query: [],
    async handler({ body, ip }) {
      await consumeRateLimit('recovery', ip);
      const { sessionToken } = RecoverySession.parse(body);
      return withTx((tx) => listRecovered(tx, sessionToken));
    },
  },
  'recovery/cancel': {
    method: 'POST', query: [],
    async handler({ body, ip, defer }) {
      await consumeRateLimit('recovery', ip);
      const input = RecoveryCancel.parse(body);
      const result = await withTx((tx) => cancelRecoveredBooking({ tx, userId: null }, input));
      defer(async () => void (await deliverDue()));
      return result;
    },
  },
};

export async function handlePublicBooking(request: Request, segments: string[], defer: (task: Deferred) => void): Promise<Response> {
  const key = segments.join('/');
  const route = Object.hasOwn(routes, key) ? routes[key] : undefined;
  if (!route) return json({ code: 'NOT_FOUND' }, 404);
  if (request.method !== route.method) return json({ code: 'METHOD_NOT_ALLOWED' }, 405);
  const query = new URL(request.url).searchParams;
  for (const [name, value] of query) {
    // Lenient routes are LINE Pay's redirect targets: unknown parameters are ignored, not refused.
    if (route.lenient ? value.length > 200 : !route.query.includes(name) || query.getAll(name).length !== 1 || value.length > 100) return json({ code: 'INVALID_QUERY' }, 400);
  }
  try {
    let body: Body = {};
    if (request.method === 'POST') {
      assertSameOrigin(request);
      body = await readJson(request, 8192);
    }
    const result = await route.handler({ query, body, ip: clientIp(request), defer, request });
    return result instanceof Response ? result : json(result);
  } catch (error) {
    return errorResponse(error);
  }
}
