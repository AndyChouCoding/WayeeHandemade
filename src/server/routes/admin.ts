import { desc } from 'drizzle-orm';
import { z } from 'zod';
import { hasPermission } from '../../shared/rbac.ts';
import { latestImage, MAX_IMAGE_BYTES, uploadImage, type AssetKind } from '../assets.ts';
import {
  AddMember, addMember, ChangePassword, changePassword, changeRole, ForgotPassword, listMembers, Login, authenticate,
  removeMember, requestPasswordReset, ResetPassword, resetPassword, UpdateMember,
} from '../auth/accounts.ts';
import { createSession, deleteSession, readSessionCookie, sessionCookie, userForSession } from '../auth/sessions.ts';
import { workingTimeOf, WorkingTimeQuery, availability, AvailabilityQuery } from '../availability.ts';
import {
  bookingsOfCustomer, changeBookingStatus, ChangeBookingStatus, CreateBooking, createBookingFromAdmin, getBooking, listBookings,
  ListBookings, RescheduleBooking, rescheduleBooking, UpdateBooking, updateBookingNote,
} from '../bookings.ts';
import {
  CreateService, createService, CreateStaff, createStaff, deleteService, deleteStaff, getService, getStaff, listServices, listStaff,
  Reorder, reorderServices, reorderStaff, UpdateService, updateService, UpdateStaff, updateStaff,
} from '../catalog.ts';
import {
  ContentInput, ContentKindParam, ContentStatus, createContent, getContent, listContent, setContentStatus, updateContent,
} from '../content.ts';
import { CourseInput, CourseOrder, createCourse, deleteCourse, listCourses, reorderCourses, updateCourse } from '../courses.ts';
import {
  CreateCustomer, createCustomer, deleteCustomer, getCustomer, ListCustomers, listCustomers, SetCustomerActive, setCustomerActive,
  UpdateCustomer, updateCustomer,
} from '../customers.ts';
import { withTx } from '../db/client.ts';
import { auditLogs } from '../db/schema.ts';
import { badRequest, forbidden, HttpError, notFound } from '../errors.ts';
import { clientIp, errorResponse, json, readBytes, readJson } from '../http.ts';
import { deliverDue } from '../notifications.ts';
import {
  CreateException, createException, getWorkingHours, ListExceptions, listExceptions, removeException, SetWorkingHours, setWorkingHours,
} from '../schedules.ts';
import {
  AdminBookSession, bookSessionFromAdmin, CancelSession, cancelSession, createSession as createClass, deleteSession as deleteClass, getSession, listSessions, SessionInput, SessionRange, updateSession,
} from '../sessions.ts';
import { getSite, UpdateSite, updateSite } from '../site.ts';
import { getSettings, getStudio, renameStudio, RenameStudio, UpdateSettings, updateSettings } from '../studio.ts';
import { match, UUID, type AdminContext, type Deferred, type Route } from './router.ts';
import { closeRefund, CloseRefundInput, refundBooking, RefundInput } from '../payments/service.ts';
import { refundPendingList } from '../payments/view.ts';

/*
 * /api/admin/* — the admin API. Paths and payloads follow the AndyStudio admin API (minus tenants,
 * plans and platform routes) so the ported admin UI works unchanged. Every request must come from
 * this origin with the X-Admin-Client header; the session is an HttpOnly, SameSite=Strict cookie.
 */

type C = AdminContext;
const ctx = (c: C) => ({ tx: c.tx, userId: c.user.id });
/** Article bodies may be 50 000 characters (up to ~150 KB of UTF-8 Chinese); everything else is far smaller. */
const MAX_ADMIN_JSON_BYTES = 256 * 1024;
const body = async <T extends z.ZodType>(c: C, schema: T): Promise<z.infer<T>> => schema.parse(await readJson(c.request, MAX_ADMIN_JSON_BYTES));
const query = <T extends z.ZodType>(c: C, schema: T): z.infer<T> => schema.parse(Object.fromEntries(c.query));
const id = (c: C, name = 'id') => {
  const value = c.params[name]!;
  if (!UUID.test(value)) throw notFound();
  return value;
};
const kind = (c: C) => {
  const parsed = ContentKindParam.safeParse(c.params.kind);
  if (!parsed.success) throw notFound();
  return parsed.data;
};
const afterBookingChange = (c: C) => c.defer(async () => void (await deliverDue()));

/** Reads a multipart upload with a `file` field, refusing bodies over the image limit. */
async function imageFile(c: C): Promise<{ bytes: Uint8Array; contentType: string }> {
  const type = c.request.headers.get('content-type') ?? '';
  if (!type.toLowerCase().startsWith('multipart/form-data')) throw new HttpError(415, 'MULTIPART_REQUIRED', 'Send multipart/form-data');
  const raw = await readBytes(c.request, MAX_IMAGE_BYTES + 64 * 1024);
  const form = await new Response(raw as BodyInit, { headers: { 'content-type': type } }).formData().catch(() => null);
  const file = form?.get('file');
  if (!file || typeof file === 'string') throw badRequest('Send the image as the `file` field');
  return { bytes: new Uint8Array(await file.arrayBuffer()), contentType: file.type };
}

const upload = (c: C, assetKind: AssetKind, serviceId: string | null = null) => imageFile(c).then((file) => uploadImage(ctx(c), assetKind, file, serviceId));

const routes: Route<C>[] = [
  { method: 'GET', path: 'auth/me', handler: async (c) => ({ ...c.user, studio: await getStudio(c.tx) }) },
  { method: 'POST', path: 'auth/password/change', handler: async (c) => void (await changePassword({ tx: c.tx, userId: c.user.id }, await body(c, ChangePassword))) },

  { method: 'GET', path: 'studio', permissions: ['studio:read'], handler: (c) => getStudio(c.tx) },
  { method: 'PATCH', path: 'studio', permissions: ['studio:update'], handler: async (c) => renameStudio(ctx(c), (await body(c, RenameStudio)).name) },
  { method: 'GET', path: 'studio/logo', permissions: ['studio:read'], handler: (c) => latestImage(c.tx, 'logo') },
  { method: 'POST', path: 'studio/logo', permissions: ['studio:update'], status: 201, handler: (c) => upload(c, 'logo') },
  { method: 'GET', path: 'settings', permissions: ['settings:read'], handler: (c) => getSettings(c.tx) },
  { method: 'PATCH', path: 'settings', permissions: ['settings:write'], handler: async (c) => updateSettings(ctx(c), await body(c, UpdateSettings)) },

  { method: 'GET', path: 'services', permissions: ['booking-service:read'], handler: (c) => listServices(c.tx) },
  { method: 'PUT', path: 'services/order', permissions: ['booking-service:write'], handler: async (c) => reorderServices(ctx(c), (await body(c, Reorder)).ids) },
  { method: 'GET', path: 'services/:id', permissions: ['booking-service:read'], handler: (c) => getService(c.tx, id(c)) },
  { method: 'POST', path: 'services', permissions: ['booking-service:write'], status: 201, handler: async (c) => createService(ctx(c), await body(c, CreateService)) },
  { method: 'PATCH', path: 'services/:id', permissions: ['booking-service:write'], handler: async (c) => updateService(ctx(c), id(c), await body(c, UpdateService)) },
  { method: 'DELETE', path: 'services/:id', permissions: ['booking-service:write'], handler: (c) => deleteService(ctx(c), id(c)) },
  { method: 'GET', path: 'services/:id/image', permissions: ['booking-service:read'], handler: (c) => latestImage(c.tx, 'service-image', id(c)) },
  { method: 'POST', path: 'services/:id/image', permissions: ['booking-service:write'], status: 201, handler: (c) => upload(c, 'service-image', id(c)) },

  { method: 'GET', path: 'staff', permissions: ['staff:read'], handler: (c) => listStaff(c.tx) },
  { method: 'PUT', path: 'staff/order', permissions: ['staff:write'], handler: async (c) => reorderStaff(ctx(c), (await body(c, Reorder)).ids) },
  { method: 'GET', path: 'staff/:id', permissions: ['staff:read'], handler: (c) => getStaff(c.tx, id(c)) },
  { method: 'POST', path: 'staff', permissions: ['staff:write'], status: 201, handler: async (c) => createStaff(ctx(c), await body(c, CreateStaff)) },
  { method: 'PATCH', path: 'staff/:id', permissions: ['staff:write'], handler: async (c) => updateStaff(ctx(c), id(c), await body(c, UpdateStaff)) },
  { method: 'DELETE', path: 'staff/:id', permissions: ['staff:write'], handler: (c) => deleteStaff(ctx(c), id(c)) },
  { method: 'GET', path: 'staff/:id/working-hours', permissions: ['schedule:read'], handler: (c) => getWorkingHours(c.tx, id(c)) },
  { method: 'PUT', path: 'staff/:id/working-hours', permissions: ['schedule:write'], handler: async (c) => setWorkingHours(ctx(c), id(c), await body(c, SetWorkingHours)) },
  { method: 'GET', path: 'schedule-exceptions', permissions: ['schedule:read'], handler: (c) => listExceptions(c.tx, query(c, ListExceptions)) },
  { method: 'POST', path: 'schedule-exceptions', permissions: ['schedule:write'], status: 201, handler: async (c) => createException(ctx(c), await body(c, CreateException)) },
  { method: 'DELETE', path: 'schedule-exceptions/:id', permissions: ['schedule:write'], handler: (c) => removeException(ctx(c), id(c)) },

  { method: 'GET', path: 'customers', permissions: ['customer:read'], handler: (c) => listCustomers(c.tx, query(c, ListCustomers)) },
  { method: 'GET', path: 'customers/:id', permissions: ['customer:read'], handler: (c) => getCustomer(c.tx, id(c)) },
  { method: 'POST', path: 'customers', permissions: ['customer:write'], status: 201, handler: async (c) => createCustomer(ctx(c), await body(c, CreateCustomer)) },
  { method: 'PATCH', path: 'customers/:id', permissions: ['customer:write'], handler: async (c) => updateCustomer(ctx(c), id(c), await body(c, UpdateCustomer)) },
  { method: 'PATCH', path: 'customers/:id/status', permissions: ['customer:write'], handler: async (c) => setCustomerActive(ctx(c), id(c), (await body(c, SetCustomerActive)).active) },
  { method: 'DELETE', path: 'customers/:id', permissions: ['customer:write'], handler: (c) => deleteCustomer(ctx(c), id(c)) },
  { method: 'GET', path: 'customers/:id/bookings', permissions: ['customer:read', 'booking:read'], handler: (c) => bookingsOfCustomer(c.tx, id(c)) },

  { method: 'GET', path: 'bookings', permissions: ['booking:read'], handler: (c) => listBookings(c.tx, query(c, ListBookings)) },
  { method: 'GET', path: 'bookings/:id', permissions: ['booking:read'], handler: (c) => getBooking(c.tx, id(c)) },
  {
    method: 'POST', path: 'bookings', permissions: ['booking:write'], status: 201,
    handler: async (c) => { const r = await createBookingFromAdmin(ctx(c), await body(c, CreateBooking)); afterBookingChange(c); return r; },
  },
  {
    method: 'POST', path: 'bookings/:id/reschedule', permissions: ['booking:write'],
    handler: async (c) => { const r = await rescheduleBooking(ctx(c), id(c), await body(c, RescheduleBooking)); afterBookingChange(c); return r; },
  },
  {
    method: 'POST', path: 'bookings/:id/status', permissions: ['booking:write'],
    handler: async (c) => { const input = await body(c, ChangeBookingStatus); const r = await changeBookingStatus(ctx(c), id(c), input.status, input.reason); afterBookingChange(c); return r; },
  },
  {
    method: 'POST', path: 'bookings/:id/refund', permissions: ['booking:read', 'payment:refund'],
    handler: async (c) => { await refundBooking(ctx(c), id(c), await body(c, RefundInput)); return getBooking(c.tx, id(c)); },
  },
  {
    method: 'POST', path: 'bookings/:id/refund/close', permissions: ['booking:read', 'payment:refund'],
    handler: async (c) => { await closeRefund(ctx(c), id(c), (await body(c, CloseRefundInput)).reason); return getBooking(c.tx, id(c)); },
  },
  { method: 'GET', path: 'payments/refund-pending', permissions: ['booking:read'], handler: (c) => refundPendingList(c.tx) },
  { method: 'PATCH', path: 'bookings/:id', permissions: ['booking:write'], handler: async (c) => updateBookingNote(ctx(c), id(c), (await body(c, UpdateBooking)).note) },
  { method: 'GET', path: 'availability', permissions: ['booking:read'], handler: (c) => availability(c.tx, query(c, AvailabilityQuery)) },
  { method: 'GET', path: 'working-time', permissions: ['booking:read'], handler: (c) => workingTimeOf(c.tx, query(c, WorkingTimeQuery)) },

  { method: 'POST', path: 'content/images', permissions: ['content:write'], status: 201, handler: (c) => upload(c, 'content-image') },
  { method: 'GET', path: 'content/:kind', permissions: ['content:read'], handler: (c) => listContent(c.tx, kind(c)) },
  { method: 'GET', path: 'content/:kind/:id', permissions: ['content:read'], handler: (c) => getContent(c.tx, kind(c), id(c)) },
  { method: 'POST', path: 'content/:kind', permissions: ['content:write'], status: 201, handler: async (c) => createContent(ctx(c), kind(c), await body(c, ContentInput)) },
  { method: 'PUT', path: 'content/:kind/:id', permissions: ['content:write'], handler: async (c) => updateContent(ctx(c), kind(c), id(c), await body(c, ContentInput)) },
  { method: 'PUT', path: 'content/:kind/:id/status', permissions: ['content:publish'], handler: async (c) => setContentStatus(ctx(c), kind(c), id(c), (await body(c, ContentStatus)).status) },

  // Courses, site pages: what customers see right away, so publishing rights are required to change them.
  { method: 'GET', path: 'courses', permissions: ['content:read'], handler: (c) => listCourses(c.tx) },
  { method: 'PUT', path: 'courses/order', permissions: ['content:publish'], handler: async (c) => reorderCourses(ctx(c), (await body(c, CourseOrder)).ids) },
  { method: 'POST', path: 'courses', permissions: ['content:publish'], status: 201, handler: async (c) => createCourse(ctx(c), await body(c, CourseInput)) },
  { method: 'PUT', path: 'courses/:id', permissions: ['content:publish'], handler: async (c) => updateCourse(ctx(c), id(c), await body(c, CourseInput)) },
  { method: 'DELETE', path: 'courses/:id', permissions: ['content:publish'], handler: (c) => deleteCourse(ctx(c), id(c)) },
  { method: 'GET', path: 'site', permissions: ['content:read'], handler: (c) => getSite(c.tx) },
  { method: 'PUT', path: 'site', permissions: ['content:publish'], handler: async (c) => updateSite(ctx(c), await body(c, UpdateSite)) },

  { method: 'GET', path: 'sessions', permissions: ['schedule:read'], handler: (c) => listSessions(c.tx, query(c, SessionRange)) },
  { method: 'POST', path: 'sessions', permissions: ['schedule:write'], status: 201, handler: async (c) => createClass(ctx(c), await body(c, SessionInput)) },
  { method: 'GET', path: 'sessions/:id', permissions: ['schedule:read', 'booking:read'], handler: (c) => getSession(c.tx, id(c)) },
  { method: 'PUT', path: 'sessions/:id', permissions: ['schedule:write'], handler: async (c) => updateSession(ctx(c), id(c), await body(c, SessionInput)) },
  { method: 'DELETE', path: 'sessions/:id', permissions: ['schedule:write'], handler: (c) => deleteClass(ctx(c), id(c)) },
  {
    method: 'POST', path: 'sessions/:id/cancel', permissions: ['schedule:write', 'booking:write'],
    handler: async (c) => { const r = await cancelSession(ctx(c), id(c), (await body(c, CancelSession)).reason); afterBookingChange(c); return r; },
  },
  {
    method: 'POST', path: 'sessions/:id/bookings', permissions: ['booking:write'], status: 201,
    handler: async (c) => { const r = await bookSessionFromAdmin(ctx(c), id(c), await body(c, AdminBookSession)); afterBookingChange(c); return r; },
  },

  { method: 'GET', path: 'members', permissions: ['member:read'], handler: (c) => listMembers(c.tx) },
  { method: 'POST', path: 'members', permissions: ['member:manage'], status: 201, handler: async (c) => addMember(ctx(c), c.user, await body(c, AddMember)) },
  { method: 'PATCH', path: 'members/:id', permissions: ['member:manage'], handler: async (c) => changeRole(ctx(c), c.user, id(c), (await body(c, UpdateMember)).role) },
  { method: 'DELETE', path: 'members/:id', permissions: ['member:manage'], handler: (c) => removeMember(ctx(c), c.user, id(c)) },
  {
    method: 'GET', path: 'audit-logs', permissions: ['audit:read'],
    handler: (c) => {
      const { limit } = z.object({ limit: z.coerce.number().int().min(1).max(500).default(100) }).parse(Object.fromEntries(c.query));
      return c.tx.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(limit);
    },
  },
];

/**
 * Same-origin requests from the admin UI only: the custom header cannot be sent cross-site without a
 * CORS preflight (which this API never grants), and Origin, when present, must be this host.
 */
function assertAdminClient(request: Request): void {
  const origin = request.headers.get('origin');
  const host = request.headers.get('host') || new URL(request.url).host;
  let sameOrigin = true;
  try {
    sameOrigin = !origin || new URL(origin).host === host;
  } catch {
    sameOrigin = false;
  }
  if (request.headers.get('x-admin-client') !== 'web' || request.headers.get('sec-fetch-site') === 'cross-site' || !sameOrigin) {
    throw forbidden('Admin requests must come from the admin UI');
  }
}

export type AdminEnv = Record<string, string | undefined>;

export async function handleAdmin(request: Request, segments: string[], defer: (task: Deferred) => void, env: AdminEnv = process.env): Promise<Response> {
  const cookies: string[] = [];
  const respond = (response: Response) => {
    for (const cookie of cookies) response.headers.append('Set-Cookie', cookie);
    return response;
  };
  try {
    assertAdminClient(request);
    const path = segments.join('/');
    const ip = clientIp(request);
    const token = readSessionCookie(request);

    // Signed-out routes.
    if (path === 'auth/login' && request.method === 'POST') {
      const input = Login.parse(await readJson(request));
      const user = await authenticate(input.email.trim(), input.password, ip);
      const session = await withTx((tx) => createSession(tx, user.id));
      cookies.push(sessionCookie(session.token, session.expiresAt));
      const studioInfo = await withTx(getStudio);
      return respond(json({ ...user, studio: studioInfo }));
    }
    if (path === 'auth/logout' && request.method === 'POST') {
      await withTx((tx) => deleteSession(tx, token));
      cookies.push(sessionCookie('', null));
      return respond(json(undefined, 204));
    }
    if (path === 'auth/password/forgot' && request.method === 'POST') {
      const { email } = ForgotPassword.parse(await readJson(request));
      const send = await requestPasswordReset(email.trim(), ip, env.SITE_URL);
      if (send) defer(send);
      return json(undefined, 204);
    }
    if (path === 'auth/password/reset' && request.method === 'POST') {
      const input = ResetPassword.parse(await readJson(request));
      await resetPassword(input.token, input.password);
      return json(undefined, 204);
    }

    const found = match(routes, request.method, segments);
    if (found === 'method') return json({ statusCode: 405, message: 'Method not allowed' }, 405);
    if (!found) return json({ statusCode: 404, message: 'Not found' }, 404);
    const { route, params } = found;
    const tasks: Deferred[] = [];
    const result = await withTx(async (tx) => {
      const user = await userForSession(tx, token);
      if (!user) throw new HttpError(401, 'UNAUTHENTICATED', 'Sign in again');
      if (route.permissions?.some((p) => !hasPermission(user.role, p))) throw forbidden('Your role does not allow this');
      return route.handler({ request, params, query: new URL(request.url).searchParams, ip, defer: (t) => tasks.push(t), tx, user, setCookie: (v) => cookies.push(v) });
    });
    // Deferred work (emails) runs only after the transaction committed.
    for (const task of tasks) defer(task);
    return respond(result === undefined ? json(undefined, 204) : json(result, route.status ?? 200));
  } catch (error) {
    if (error instanceof HttpError && error.status === 401) cookies.push(sessionCookie('', null));
    return respond(errorResponse(error));
  }
}
