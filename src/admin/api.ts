import type { SiteContentValue } from '@/server/site';
import type { Currency, Role, StudioSettings as SettingsFields } from '@/shared';

export type Me = { id: string; email: string; name: string; role: Role; studio: Studio };
export type Studio = { name: string; createdAt: string };
export type Member = { id: string; userId: string; email: string; name: string; role: Role; createdAt: string };
export type AuditLog = {
  id: string;
  action: string;
  actorUserId: string | null;
  targetType: string | null;
  targetId: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
};

export type StudioSettings = SettingsFields & { updatedAt: string };
export type AssetUrl = { id: string; url: string; contentType: string };
/** Upload limit of the API (below Vercel's 4.5 MB request body limit). */
export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

async function uploadImage(path: string, file: File): Promise<AssetUrl> {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) throw new Error('僅支援 PNG、JPEG、WebP 圖片');
  if (file.size < 1 || file.size > MAX_IMAGE_BYTES) throw new Error('圖片大小須介於 1 B 至 4 MiB');
  const body = new FormData();
  body.append('file', file);
  return request<AssetUrl>('POST', path, body);
}

export type Service = {
  id: string;
  name: string;
  description: string;
  durationMin: number;
  bufferBeforeMin: number;
  bufferAfterMin: number;
  priceAmount: number;
  currency: Currency;
  active: boolean;
  sortOrder: number;
};
export type ServiceInput = Pick<Service, 'name' | 'description' | 'durationMin' | 'bufferBeforeMin' | 'bufferAfterMin' | 'priceAmount' | 'active'>;

export type Staff = {
  id: string;
  displayName: string;
  title: string;
  userId: string | null;
  active: boolean;
  sortOrder: number;
  serviceIds: string[];
};
export type StaffInput = Pick<Staff, 'displayName' | 'title' | 'userId' | 'active' | 'serviceIds'>;

export type WorkingHoursEntry = { weekday: number; start: string; end: string };
export type ScheduleException = {
  id: string;
  staffId: string | null;
  kind: 'off' | 'extra';
  start: string;
  end: string;
  startLocal: string;
  endLocal: string;
  note: string;
};
export type ScheduleExceptionInput = Pick<ScheduleException, 'staffId' | 'kind' | 'note'> & { start: string; end: string };

export type Customer = { id: string; name: string; phone: string | null; email: string | null; note: string; active: boolean; hasBookings: boolean; createdAt: string };
export type CustomerInput = Pick<Customer, 'name' | 'phone' | 'email' | 'note'>;
export type BookingStatus = 'pending' | 'confirmed' | 'cancelled' | 'completed' | 'no_show' | 'awaiting_payment';
export type Booking = {
  id: string;
  serviceName: string;
  /** Null for seats in a class session (`sessionId`). */
  staffId: string | null;
  sessionId: string | null;
  sessionKind: 'fixed' | 'open' | 'market' | null;
  people: number;
  priceText: string;
  lineName: string;
  customer: Pick<Customer, 'id' | 'name' | 'phone' | 'email'>;
  serviceId: string | null;
  start: string;
  end: string;
  blockedStart: string;
  blockedEnd: string;
  startLocal: string;
  endLocal: string;
  status: BookingStatus;
  source: 'admin' | 'public';
  priceAmount: number;
  currency: Currency;
  note: string;
};

export type BookingEvent = {
  type: 'created' | 'status_changed' | 'rescheduled';
  fromStatus: BookingStatus | null;
  toStatus: BookingStatus | null;
  fromStartLocal: string | null;
  toStartLocal: string | null;
  fromStaffId: string | null;
  toStaffId: string | null;
  actorUserId: string | null;
  reason: string;
  createdAt: string;
};
/** LINE Pay payment of a booking (amounts in whole TWD). */
export type Payment = {
  orderId: string;
  transactionId: string | null;
  status: 'requested' | 'paid' | 'failed' | 'cancelled' | 'expired';
  amount: number;
  currency: Currency;
  refundedAmount: number;
  refundableAmount: number;
  paidAt: string | null;
  failureCode: string | null;
  refundClosedAt: string | null;
  refundPending: boolean;
  refunds: { amount: number; reason: string; actorUserId: string | null; createdAt: string }[];
};
export type RefundPending = { bookingId: string; serviceName: string; customerName: string; startLocal: string; amount: number; refundableAmount: number; currency: Currency };
export type BookingDetail = Booking & { events: BookingEvent[]; payment: Payment | null };
export type NewBooking = {
  serviceId: string;
  staffId: string;
  /** Local "YYYY-MM-DDTHH:MM" in the tenant time zone. */
  start: string;
  customerId?: string;
  customer?: { name: string; phone?: string | null; email?: string | null };
  status?: 'pending' | 'confirmed';
  note?: string;
};
export type WorkingTime = { timezone: string; staff: { staffId: string; spans: { start: string; end: string }[] }[] };

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    /** Machine-readable reason, e.g. FEATURE_LIMIT_REACHED. */
    readonly code?: string,
  ) {
    super(message);
  }
}

// The session is an HttpOnly cookie scoped to /api/admin that scripts never see. Every request
// carries X-Admin-Client, which the API requires (a cross-site page cannot send it without CORS).
let onSessionLost: () => void = () => {};

export function setSessionLostHandler(handler: () => void) {
  onSessionLost = handler;
}

async function send<T>(method: string, path: string, body?: unknown): Promise<T> {
  const form = body instanceof FormData;
  const res = await fetch(`/api/admin${path}`, {
    method,
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { 'x-admin-client': 'web', ...(body !== undefined && !form && { 'content-type': 'application/json' }) },
    body: body === undefined ? undefined : form ? body : JSON.stringify(body),
  });
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const message = Array.isArray(data?.message) ? data.message.join('、') : (data?.message ?? res.statusText);
    throw new ApiError(res.status, message, typeof data?.code === 'string' ? data.code : undefined);
  }
  return data as T;
}

/** Authenticated request; a 401 means the session ended (expired, signed out elsewhere, password reset). */
export async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  try {
    return await send<T>(method, path, body);
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) onSessionLost();
    throw err;
  }
}

export type ContentKind = 'posts' | 'products';
export interface ContentInput {
  title: string; slug: string; category: string; excerpt: string; body: string;
  imageIds: string[]; priceAmount: number; currency: string;
  material: string; dimensions: string; productionTime: string;
}
export interface ContentEntry extends ContentInput {
  id: string; kind: ContentKind; status: 'draft' | 'published' | 'archived';
  images: AssetUrl[]; publishedAt: string | null; updatedAt: string;
}
/** Per person: a whole-number price, or free text when `priceAmount` is null. */
export interface CourseInput {
  slug: string; name: string; note: string; tags: string[]; description: string; duration: string; technique: string; audience: string; groupSize: string;
  priceAmount: number | null; priceText: string; imageIds: string[]; wish: boolean; published: boolean;
}
export interface Course extends CourseInput { id: string; images: AssetUrl[] }
export interface SessionInput {
  kind: 'fixed' | 'open' | 'market'; courseId: string | null; title: string;
  /** Local "YYYY-MM-DDTHH:MM" in the studio time zone. */
  start: string; end: string;
  capacity: number | null; reserved: number; priceAmount: number | null; priceText: string;
  choices: { category: string; courseIds: string[] }[]; featured: boolean; note: string;
}
export interface ClassSession extends SessionInput { id: string; name: string; courseName: string | null; status: 'scheduled' | 'cancelled'; seats: number; booked: number }
export type SessionDetail = ClassSession & { bookings: Booking[] };
export interface SessionBookingInput {
  start?: string; category?: string; courseId?: string; people: number; customer: { name: string; email?: string; phone?: string }; lineName: string; note: string; allowOverbook: boolean;
}
export type SiteDoc = { value: SiteContentValue; images: Record<string, string>; updatedAt: string | null };
export const api = {
  courses: () => request<Course[]>('GET', '/courses'),
  saveCourse: (input: CourseInput, id?: string) => request<Course>(id ? 'PUT' : 'POST', `/courses${id ? `/${id}` : ''}`, input),
  deleteCourse: (id: string) => request<void>('DELETE', `/courses/${id}`),
  reorderCourses: (ids: string[]) => request<Course[]>('PUT', '/courses/order', { ids }),
  sessions: (from: string, to: string) => request<ClassSession[]>('GET', `/sessions?from=${from}&to=${to}`),
  session: (id: string) => request<SessionDetail>('GET', `/sessions/${id}`),
  saveSession: (input: SessionInput, id?: string) => request<ClassSession>(id ? 'PUT' : 'POST', `/sessions${id ? `/${id}` : ''}`, input),
  cancelSession: (id: string) => request<ClassSession>('POST', `/sessions/${id}/cancel`, {}),
  deleteSession: (id: string) => request<void>('DELETE', `/sessions/${id}`),
  bookSession: (id: string, input: SessionBookingInput) => request<SessionDetail>('POST', `/sessions/${id}/bookings`, input),
  site: () => request<SiteDoc>('GET', '/site'),
  saveSite: (doc: Pick<SiteDoc, 'value' | 'updatedAt'>) => request<SiteDoc>('PUT', '/site', doc),
  content: (kind: ContentKind) => request<ContentEntry[]>('GET', `/content/${kind}`),
  saveContent: (kind: ContentKind, input: ContentInput, id?: string) => request<ContentEntry>(id ? 'PUT' : 'POST', `/content/${kind}${id ? `/${id}` : ''}`, input),
  contentStatus: (kind: ContentKind, id: string, status: ContentEntry['status']) => request<ContentEntry>('PUT', `/content/${kind}/${id}/status`, { status }),
  uploadContentImage: (file: File) => uploadImage('/content/images', file),
  login: (email: string, password: string) => send<Me>('POST', '/auth/login', { email, password }),
  logout: () => send<void>('POST', '/auth/logout').catch(() => undefined),
  forgotPassword: (email: string) => send<void>('POST', '/auth/password/forgot', { email }),
  resetPassword: (token: string, password: string) => send<void>('POST', '/auth/password/reset', { token, password }),
  changePassword: (currentPassword: string, newPassword: string) => request<void>('POST', '/auth/password/change', { currentPassword, newPassword }),
  me: () => send<Me>('GET', '/auth/me'),
  studio: () => request<Studio>('GET', '/studio'),
  studioLogo: () => request<AssetUrl | null>('GET', '/studio/logo'),
  uploadStudioLogo: (file: File) => uploadImage('/studio/logo', file),
  renameStudio: (name: string) => request<Studio>('PATCH', '/studio', { name }),
  settings: () => request<StudioSettings>('GET', '/settings'),
  updateSettings: (changes: Partial<SettingsFields>) => request<StudioSettings>('PATCH', '/settings', changes),
  services: () => request<Service[]>('GET', '/services'),
  serviceImage: (id: string) => request<AssetUrl | null>('GET', `/services/${id}/image`),
  uploadServiceImage: (id: string, file: File) => uploadImage(`/services/${id}/image`, file),
  createService: (input: ServiceInput) => request<Service>('POST', '/services', input),
  updateService: (id: string, changes: Partial<ServiceInput>) => request<Service>('PATCH', `/services/${id}`, changes),
  deleteService: (id: string) => request<void>('DELETE', `/services/${id}`),
  reorderServices: (ids: string[]) => request<Service[]>('PUT', '/services/order', { ids }),
  staff: () => request<Staff[]>('GET', '/staff'),
  createStaff: (input: StaffInput) => request<Staff>('POST', '/staff', input),
  updateStaff: (id: string, changes: Partial<StaffInput>) => request<Staff>('PATCH', `/staff/${id}`, changes),
  deleteStaff: (id: string) => request<void>('DELETE', `/staff/${id}`),
  reorderStaff: (ids: string[]) => request<Staff[]>('PUT', '/staff/order', { ids }),
  workingHours: (staffId: string) => request<{ hours: WorkingHoursEntry[] }>('GET', `/staff/${staffId}/working-hours`),
  setWorkingHours: (staffId: string, hours: WorkingHoursEntry[]) =>
    request<{ hours: WorkingHoursEntry[] }>('PUT', `/staff/${staffId}/working-hours`, { hours }),
  scheduleExceptions: (from: string, to: string) => request<ScheduleException[]>('GET', `/schedule-exceptions?from=${from}&to=${to}`),
  addScheduleException: (input: ScheduleExceptionInput) => request<ScheduleException>('POST', '/schedule-exceptions', input),
  removeScheduleException: (id: string) => request<void>('DELETE', `/schedule-exceptions/${id}`),
  customers: (q: string, offset = 0, limit = 50, status: 'active' | 'inactive' | 'all' = 'all') =>
    request<{ items: Customer[]; total: number }>('GET', `/customers?q=${encodeURIComponent(q)}&limit=${limit}&offset=${offset}&status=${status}`),
  createCustomer: (input: CustomerInput) => request<Customer>('POST', '/customers', input),
  updateCustomer: (id: string, changes: Partial<CustomerInput>) => request<Customer>('PATCH', `/customers/${id}`, changes),
  setCustomerActive: (id: string, active: boolean) => request<Customer>('PATCH', `/customers/${id}/status`, { active }),
  deleteCustomer: (id: string) => request<void>('DELETE', `/customers/${id}`),
  customerBookings: (id: string) => request<Booking[]>('GET', `/customers/${id}/bookings`),
  bookings: (from: string, to: string, staffId?: string) =>
    request<Booking[]>('GET', `/bookings?from=${from}&to=${to}${staffId ? `&staffId=${staffId}` : ''}`),
  booking: (id: string) => request<BookingDetail>('GET', `/bookings/${id}`),
  createBooking: (input: NewBooking) => request<BookingDetail>('POST', '/bookings', input),
  rescheduleBooking: (id: string, input: { start: string; staffId?: string; reason?: string }) =>
    request<BookingDetail>('POST', `/bookings/${id}/reschedule`, input),
  refundBooking: (id: string, amount: number, reason?: string) => request<BookingDetail>('POST', `/bookings/${id}/refund`, { amount, reason }),
  closeRefund: (id: string, reason?: string) => request<BookingDetail>('POST', `/bookings/${id}/refund/close`, { reason }),
  refundPending: () => request<RefundPending[]>('GET', '/payments/refund-pending'),
  changeBookingStatus: (id: string, status: Exclude<BookingStatus, 'pending' | 'awaiting_payment'>, reason?: string) =>
    request<BookingDetail>('POST', `/bookings/${id}/status`, { status, reason }),
  updateBookingNote: (id: string, note: string) => request<BookingDetail>('PATCH', `/bookings/${id}`, { note }),
  workingTime: (from: string, to: string, staffId?: string) =>
    request<WorkingTime>('GET', `/working-time?from=${from}&to=${to}${staffId ? `&staffId=${staffId}` : ''}`),
  members: () => request<Member[]>('GET', '/members'),
  addMember: (input: { email: string; name: string; role: Role; password: string }) =>
    request<Member>('POST', '/members', input),
  changeRole: (id: string, role: Role) => request<Member>('PATCH', `/members/${id}`, { role }),
  removeMember: (id: string) => request<void>('DELETE', `/members/${id}`),
  auditLogs: (limit = 100) => request<AuditLog[]>('GET', `/audit-logs?limit=${limit}`),
};
