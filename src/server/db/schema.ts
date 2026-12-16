import { sql } from 'drizzle-orm';
import { boolean, customType, integer, jsonb, pgEnum, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { ROLES } from '../../shared/rbac.ts';

/*
 * Single-studio schema. Ported from the AndyStudio platform without tenants: every row belongs to
 * this studio. Constraints that the TypeScript schema cannot express (exclusion constraints,
 * checks, partial unique indexes) live in migrations/0001_init.sql; this file only describes the
 * columns for typed queries.
 */

export const roleEnum = pgEnum('member_role', ROLES);
export const userStatusEnum = pgEnum('user_status', ['active', 'disabled']);
export const scheduleExceptionKindEnum = pgEnum('schedule_exception_kind', ['off', 'extra']);
export const bookingStatusEnum = pgEnum('booking_status', ['pending', 'confirmed', 'cancelled', 'completed', 'no_show', 'awaiting_payment']);
export const bookingSourceEnum = pgEnum('booking_source', ['admin', 'public']);
export const bookingEventEnum = pgEnum('booking_event', ['created', 'status_changed', 'rescheduled']);

/** A half-open UTC interval `[start, end)`, stored as PostgreSQL `tstzrange`. */
export interface Period {
  start: Date;
  end: Date;
}

/** `tstzrange` ↔ Period. Only bounded, half-open ranges are written. */
export const tstzrange = customType<{ data: Period; driverData: string }>({
  dataType: () => 'tstzrange',
  toDriver: ({ start, end }) => `[${start.toISOString()},${end.toISOString()})`,
  fromDriver: (value) => {
    const [start, end] = value.slice(1, -1).split(',').map((s) => new Date(s.replace(/"/g, '')));
    return { start: start!, end: end! };
  },
});

const createdAt = timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
const timestamps = {
  createdAt,
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
};

/** The one studio row (id = 1): name, time zone, currency, booking rules and email options. */
export const studio = pgTable('studio', {
  id: integer('id').primaryKey().default(1),
  name: text('name').notNull(),
  timezone: text('timezone').notNull(),
  currency: text('currency').notNull(),
  minLeadMinutes: integer('min_lead_minutes').notNull(),
  maxAdvanceDays: integer('max_advance_days').notNull(),
  cancelCutoffMinutes: integer('cancel_cutoff_minutes').notNull(),
  slotIntervalMinutes: integer('slot_interval_minutes').notNull(),
  requireConfirmation: boolean('require_confirmation').notNull(),
  bookingNotificationsEnabled: boolean('booking_notifications_enabled').notNull(),
  bookingAdminNotificationsEnabled: boolean('booking_admin_notifications_enabled').notNull(),
  bookingAdminNotificationEmail: text('booking_admin_notification_email').notNull(),
  mailFromName: text('mail_from_name').notNull(),
  mailReplyTo: text('mail_reply_to').notNull(),
  storefrontUrl: text('storefront_url').notNull(),
  /** Classroom seats, shared by all class sessions running at the same time. */
  classCapacity: integer('class_capacity').notNull().default(6),
  ...timestamps,
});

/** Admin accounts. One role each; exactly one owner (partial unique index). */
export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').notNull(),
  name: text('name').notNull(),
  passwordHash: text('password_hash').notNull(),
  role: roleEnum('role').notNull(),
  status: userStatusEnum('status').notNull().default('active'),
  ...timestamps,
});

/** Admin sign-in sessions. Only the SHA-256 of the cookie value is stored. */
export const sessions = pgTable('sessions', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull(),
  tokenHash: text('token_hash').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt,
});

/** Failed sign-ins and reset requests per hashed throttle key. */
export const loginFailures = pgTable('login_failures', {
  id: uuid('id').primaryKey().defaultRandom(),
  keyHash: text('key_hash').notNull(),
  failedAt: timestamp('failed_at', { withTimezone: true }).notNull().defaultNow(),
});

/** One-time password reset links: hashes only, at most one live link per user. */
export const passwordResetTokens = pgTable('password_reset_tokens', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull(),
  tokenHash: text('token_hash').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt,
});

export const services = pgTable('services', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  durationMin: integer('duration_min').notNull(),
  bufferBeforeMin: integer('buffer_before_min').notNull().default(0),
  bufferAfterMin: integer('buffer_after_min').notNull().default(0),
  /** Integer in the currency's minor unit (CURRENCIES[currency].digits). */
  priceAmount: integer('price_amount').notNull().default(0),
  currency: text('currency').notNull(),
  active: boolean('active').notNull().default(true),
  sortOrder: integer('sort_order').notNull().default(0),
  ...timestamps,
});

export const staff = pgTable('staff', {
  id: uuid('id').primaryKey().defaultRandom(),
  displayName: text('display_name').notNull(),
  title: text('title').notNull().default(''),
  /** Optional link to an admin account (one staff record per account). */
  userId: uuid('user_id'),
  active: boolean('active').notNull().default(true),
  sortOrder: integer('sort_order').notNull().default(0),
  ...timestamps,
});

export const staffServices = pgTable('staff_services', {
  staffId: uuid('staff_id').notNull(),
  serviceId: uuid('service_id').notNull(),
}, (t) => [primaryKey({ columns: [t.staffId, t.serviceId] })]);

/** Weekly hours as local wall-clock minutes (0–1440) in the studio time zone. */
export const workingHours = pgTable('working_hours', {
  id: uuid('id').primaryKey().defaultRandom(),
  staffId: uuid('staff_id').notNull(),
  /** 0 = Sunday … 6 = Saturday. */
  weekday: integer('weekday').notNull(),
  startMinute: integer('start_minute').notNull(),
  endMinute: integer('end_minute').notNull(),
});

/** `off` (leave, holidays) or `extra` hours over a UTC period; staff null = studio-wide closure. */
export const scheduleExceptions = pgTable('schedule_exceptions', {
  id: uuid('id').primaryKey().defaultRandom(),
  staffId: uuid('staff_id'),
  kind: scheduleExceptionKindEnum('kind').notNull(),
  period: tstzrange('period').notNull(),
  note: text('note').notNull().default(''),
  createdAt,
});

export const customers = pgTable('customers', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  phone: text('phone'),
  email: text('email'),
  note: text('note').notNull().default(''),
  active: boolean('active').notNull().default(true),
  ...timestamps,
});

/** A class shown on the storefront; `wish` ones are opened on request. Prices are per person. */
export const courses = pgTable('courses', {
  id: uuid('id').primaryKey().defaultRandom(),
  slug: text('slug').notNull(),
  name: text('name').notNull(),
  note: text('note').notNull().default(''),
  tags: text('tags').array().notNull().default(sql`'{}'::text[]`),
  description: text('description').notNull().default(''),
  duration: text('duration').notNull().default(''),
  technique: text('technique').notNull().default(''),
  audience: text('audience').notNull().default(''),
  groupSize: text('group_size').notNull().default(''),
  /** Null: the price is `priceText`. */
  priceAmount: integer('price_amount'),
  priceText: text('price_text').notNull().default(''),
  imageIds: uuid('image_ids').array().notNull().default(sql`'{}'::uuid[]`),
  wish: boolean('wish').notNull().default(false),
  published: boolean('published').notNull().default(false),
  sortOrder: integer('sort_order').notNull().default(0),
  ...timestamps,
});

export type SessionKind = 'fixed' | 'open' | 'market';
export type SessionChoice = { category: string; courseIds: string[] };

/** A scheduled class. Seats are counted under an advisory lock (src/server/sessions.ts). */
export const classSessions = pgTable('class_sessions', {
  id: uuid('id').primaryKey().defaultRandom(),
  kind: text('kind').$type<SessionKind>().notNull(),
  courseId: uuid('course_id'),
  title: text('title').notNull().default(''),
  period: tstzrange('period').notNull(),
  capacity: integer('capacity'),
  reserved: integer('reserved').notNull().default(0),
  priceAmount: integer('price_amount'),
  priceText: text('price_text').notNull().default(''),
  choices: jsonb('choices').$type<SessionChoice[]>().notNull().default([]),
  featured: boolean('featured').notNull().default(false),
  status: text('status').$type<'scheduled' | 'cancelled'>().notNull().default('scheduled'),
  note: text('note').notNull().default(''),
  importKey: text('import_key'),
  ...timestamps,
});

export const siteContent = pgTable('site_content', {
  id: integer('id').primaryKey().default(1),
  value: jsonb('value').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * `period` is the customer's time; `blocked_period` adds the service buffers. Pending and confirmed
 * bookings of one staff member never overlap (exclusion constraint bookings_no_overlap). A booking has
 * either a service and staff member, or a class session (`sessionId`, seats = `people`).
 */
export const bookings = pgTable('bookings', {
  id: uuid('id').primaryKey().defaultRandom(),
  serviceId: uuid('service_id'),
  staffId: uuid('staff_id'),
  sessionId: uuid('session_id'),
  people: integer('people').notNull().default(1),
  customerId: uuid('customer_id').notNull(),
  period: tstzrange('period').notNull(),
  blockedPeriod: tstzrange('blocked_period').notNull(),
  status: bookingStatusEnum('status').notNull(),
  source: bookingSourceEnum('source').notNull(),
  serviceName: text('service_name').notNull(),
  priceAmount: integer('price_amount').notNull(),
  currency: text('currency').notNull(),
  /** Class sessions: the per-person price as shown ("NT$690／人", "依作品而定"). */
  priceText: text('price_text').notNull().default(''),
  lineName: text('line_name').notNull().default(''),
  note: text('note').notNull().default(''),
  /** SHA-256 of the customer's management token (public bookings); never the token itself. */
  manageTokenHash: text('manage_token_hash'),
  ...timestamps,
});

/** Append-only booking history; actor null = the customer through the public API. */
export const bookingEvents = pgTable('booking_events', {
  id: uuid('id').primaryKey().defaultRandom(),
  bookingId: uuid('booking_id').notNull(),
  type: bookingEventEnum('type').notNull(),
  fromStatus: bookingStatusEnum('from_status'),
  toStatus: bookingStatusEnum('to_status'),
  fromPeriod: tstzrange('from_period'),
  toPeriod: tstzrange('to_period'),
  fromStaffId: uuid('from_staff_id'),
  toStaffId: uuid('to_staff_id'),
  actorUserId: uuid('actor_user_id'),
  reason: text('reason').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql`clock_timestamp()`),
});

export const PAYMENT_STATUSES = ['requested', 'paid', 'failed', 'cancelled', 'expired'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

/** One LINE Pay payment per booking (migrations/0003_payments.sql). */
export const payments = pgTable('payments', {
  id: uuid('id').primaryKey().defaultRandom(),
  bookingId: uuid('booking_id').notNull(),
  provider: text('provider').notNull().default('linepay'),
  orderId: text('order_id').notNull(),
  transactionId: text('transaction_id'),
  amount: integer('amount').notNull(),
  currency: text('currency').notNull(),
  status: text('status').$type<PaymentStatus>().notNull(),
  refundedAmount: integer('refunded_amount').notNull().default(0),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  confirmAttemptedAt: timestamp('confirm_attempted_at', { withTimezone: true }),
  paidAt: timestamp('paid_at', { withTimezone: true }),
  failureCode: text('failure_code'),
  refundClosedAt: timestamp('refund_closed_at', { withTimezone: true }),
  manageTokenEncrypted: text('manage_token_encrypted'),
  ...timestamps,
});

export const paymentRefunds = pgTable('payment_refunds', {
  id: uuid('id').primaryKey().defaultRandom(),
  paymentId: uuid('payment_id').notNull(),
  amount: integer('amount').notNull(),
  reason: text('reason').notNull().default(''),
  refundTransactionId: text('refund_transaction_id'),
  actorUserId: uuid('actor_user_id'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql`clock_timestamp()`),
});

/** A durable, one-attempt claim per booking email (customer or administrator). */
export const bookingNotifications = pgTable('booking_notifications', {
  id: uuid('id').primaryKey().defaultRandom(),
  bookingId: uuid('booking_id').notNull(),
  dedupeKey: text('dedupe_key').notNull(),
  audience: text('audience').notNull(),
  kind: text('kind').notNull(),
  startAt: timestamp('start_at', { withTimezone: true }).notNull(),
  previousStartAt: timestamp('previous_start_at', { withTimezone: true }),
  /** Not sent before this instant (reminders); the cron sweep delivers due rows. */
  dueAt: timestamp('due_at', { withTimezone: true }).notNull().defaultNow(),
  claimedAt: timestamp('claimed_at', { withTimezone: true }),
  sentAt: timestamp('sent_at', { withTimezone: true }),
  skippedAt: timestamp('skipped_at', { withTimezone: true }),
  /** AES-256-GCM sealed management token for the customer's first email; cleared on claim/skip. */
  manageTokenEncrypted: text('manage_token_encrypted'),
  createdAt,
});

/** Short-lived recovery challenges; contact, code and session are stored only as hashes. */
export const publicBookingRecoveries = pgTable('public_booking_recoveries', {
  id: uuid('id').primaryKey().defaultRandom(),
  customerId: uuid('customer_id'),
  contactHash: text('contact_hash').notNull(),
  codeHash: text('code_hash').notNull(),
  attempts: integer('attempts').notNull().default(0),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  verifiedAt: timestamp('verified_at', { withTimezone: true }),
  sessionHash: text('session_hash'),
  sessionExpiresAt: timestamp('session_expires_at', { withTimezone: true }),
  createdAt,
});

/** Uploaded images (logo, service images, content images), stored in Blob storage or on disk. */
export const assets = pgTable('assets', {
  id: uuid('id').primaryKey().defaultRandom(),
  serviceId: uuid('service_id'),
  kind: text('kind').notNull(),
  /** Storage key (Blob pathname or local file name). */
  objectKey: text('object_key').notNull(),
  /** Public URL the browser loads. */
  url: text('url').notNull(),
  contentType: text('content_type').notNull(),
  size: integer('size').notNull(),
  createdAt,
});

/** Requests to rate-limited public routes, per hashed key; old rows are deleted as they are read. */
export const publicRateHits = pgTable('public_rate_hits', {
  id: uuid('id').primaryKey().defaultRandom(),
  action: text('action').notNull(),
  keyHash: text('key_hash').notNull(),
  createdAt,
});

/** Append-only record of admin changes. */
export const auditLogs = pgTable('audit_logs', {
  id: uuid('id').primaryKey().defaultRandom(),
  actorUserId: uuid('actor_user_id'),
  action: text('action').notNull(),
  targetType: text('target_type'),
  targetId: text('target_id'),
  metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql`clock_timestamp()`),
});

/** Articles (`posts`) and products. Images refer only to stored content images. */
export const contentEntries = pgTable('content_entries', {
  id: uuid('id').primaryKey().defaultRandom(),
  kind: text('kind').notNull(),
  slug: text('slug').notNull(),
  title: text('title').notNull(),
  category: text('category').notNull().default(''),
  excerpt: text('excerpt').notNull().default(''),
  body: text('body').notNull().default(''),
  status: text('status').notNull().default('draft'),
  imageIds: uuid('image_ids').array().notNull().default(sql`'{}'::uuid[]`),
  priceAmount: integer('price_amount').notNull().default(0),
  currency: text('currency').notNull().default('TWD'),
  material: text('material').notNull().default(''),
  dimensions: text('dimensions').notNull().default(''),
  productionTime: text('production_time').notNull().default(''),
  publishedAt: timestamp('published_at', { withTimezone: true }),
  ...timestamps,
});

export type StudioRow = typeof studio.$inferSelect;
export type User = typeof users.$inferSelect;
export type Service = typeof services.$inferSelect;
export type Staff = typeof staff.$inferSelect;
export type ScheduleException = typeof scheduleExceptions.$inferSelect;
export type Customer = typeof customers.$inferSelect;
export type Booking = typeof bookings.$inferSelect;
export type BookingEvent = typeof bookingEvents.$inferSelect;
export type Asset = typeof assets.$inferSelect;
export type Payment = typeof payments.$inferSelect;
export type PaymentRefund = typeof paymentRefunds.$inferSelect;
export type Course = typeof courses.$inferSelect;
export type ClassSession = typeof classSessions.$inferSelect;
export type ContentRow = typeof contentEntries.$inferSelect;
