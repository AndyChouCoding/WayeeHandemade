import { withTx } from '../db/client.ts';
import { assertSameOrigin, clientIp, errorResponse, json, readJson } from '../http.ts';
import { deliverDue } from '../notifications.ts';
import {
  bookPublic, CancelPublicBooking, cancelWithToken, CreatePublicBooking, ManageBooking, manageBooking,
  publicAvailability, publicServices, publicStaff, PublicStaffQuery, publicStudio,
} from '../public-booking.ts';
import { AvailabilityQuery } from '../availability.ts';
import { consumeRateLimit } from '../rate-limit.ts';
import { cancelRecoveredBooking, invalidCode, listRecovered, RecoveryCancel, RecoveryRequest, RecoverySession, RecoveryVerify, requestRecovery, sendRecoveryCode, verifyRecovery } from '../recovery.ts';
import type { Deferred } from './router.ts';

/*
 * /api/booking/* — the storefront's public booking API. Same paths, query parameters and answers
 * as the former proxy to AndyStudio's /public/:slug API, so the booking UI is unchanged.
 */

type Body = Record<string, unknown>;
type Handler = (input: { query: URLSearchParams; body: Body; ip: string; defer: (task: Deferred) => void }) => Promise<unknown>;
const routes: Record<string, { method: 'GET' | 'POST'; query: string[]; handler: Handler }> = {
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
      const created = await withTx((tx) => bookPublic({ tx, userId: null }, input));
      defer(async () => void (await deliverDue()));
      return json(created, 201);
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
    if (!route.query.includes(name) || query.getAll(name).length !== 1 || value.length > 100) return json({ code: 'INVALID_QUERY' }, 400);
  }
  try {
    let body: Body = {};
    if (request.method === 'POST') {
      assertSameOrigin(request);
      body = await readJson(request, 8192);
    }
    const result = await route.handler({ query, body, ip: clientIp(request), defer });
    return result instanceof Response ? result : json(result);
  } catch (error) {
    return errorResponse(error);
  }
}
