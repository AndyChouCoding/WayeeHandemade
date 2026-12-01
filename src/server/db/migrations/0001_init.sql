-- WayeeHandemade single-studio schema, ported from the AndyStudio platform (tenants, plans, RLS and
-- platform tables removed). Constraints keep the same guarantees: no double booking, no overlapping
-- working hours, hashed secrets only.

CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TYPE member_role AS ENUM ('owner', 'admin', 'editor', 'viewer');
CREATE TYPE user_status AS ENUM ('active', 'disabled');
CREATE TYPE schedule_exception_kind AS ENUM ('off', 'extra');
CREATE TYPE booking_status AS ENUM ('pending', 'confirmed', 'cancelled', 'completed', 'no_show');
CREATE TYPE booking_source AS ENUM ('admin', 'public');
CREATE TYPE booking_event AS ENUM ('created', 'status_changed', 'rescheduled');

CREATE TABLE studio (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
  timezone text NOT NULL DEFAULT 'Asia/Taipei',
  currency text NOT NULL DEFAULT 'TWD' CHECK (currency ~ '^[A-Z]{3}$'),
  min_lead_minutes integer NOT NULL DEFAULT 60 CHECK (min_lead_minutes BETWEEN 0 AND 43200),
  max_advance_days integer NOT NULL DEFAULT 60 CHECK (max_advance_days BETWEEN 1 AND 365),
  cancel_cutoff_minutes integer NOT NULL DEFAULT 1440 CHECK (cancel_cutoff_minutes BETWEEN 0 AND 43200),
  slot_interval_minutes integer NOT NULL DEFAULT 30 CHECK (slot_interval_minutes IN (5, 10, 15, 20, 30, 60)),
  require_confirmation boolean NOT NULL DEFAULT false,
  booking_notifications_enabled boolean NOT NULL DEFAULT true,
  booking_admin_notifications_enabled boolean NOT NULL DEFAULT false,
  booking_admin_notification_email text NOT NULL DEFAULT '' CHECK (length(booking_admin_notification_email) <= 254),
  mail_from_name text NOT NULL DEFAULT '' CHECK (length(mail_from_name) <= 100),
  mail_reply_to text NOT NULL DEFAULT '' CHECK (length(mail_reply_to) <= 254),
  storefront_url text NOT NULL DEFAULT '' CHECK (length(storefront_url) <= 200),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO studio (id, name) VALUES (1, '微雨漫作');

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL CHECK (length(email) BETWEEN 3 AND 254),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
  password_hash text NOT NULL,
  role member_role NOT NULL,
  status user_status NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_email_lower_idx ON users (lower(email));
CREATE UNIQUE INDEX users_one_owner_idx ON users (role) WHERE role = 'owner';

CREATE TABLE sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_user_idx ON sessions (user_id);
CREATE INDEX sessions_expires_idx ON sessions (expires_at);

CREATE TABLE login_failures (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key_hash text NOT NULL,
  failed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX login_failures_key_idx ON login_failures (key_hash, failed_at);
CREATE INDEX login_failures_failed_at_idx ON login_failures (failed_at);

CREATE TABLE password_reset_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES users (id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX password_reset_tokens_expires_idx ON password_reset_tokens (expires_at);

CREATE TABLE services (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
  description text NOT NULL DEFAULT '' CHECK (length(description) <= 2000),
  duration_min integer NOT NULL CHECK (duration_min BETWEEN 5 AND 1440),
  buffer_before_min integer NOT NULL DEFAULT 0,
  buffer_after_min integer NOT NULL DEFAULT 0,
  price_amount integer NOT NULL DEFAULT 0 CHECK (price_amount >= 0),
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT services_buffers_check CHECK (buffer_before_min BETWEEN 0 AND 240 AND buffer_after_min BETWEEN 0 AND 240)
);
CREATE INDEX services_sort_idx ON services (sort_order);

CREATE TABLE staff (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  display_name text NOT NULL CHECK (length(display_name) BETWEEN 1 AND 100),
  title text NOT NULL DEFAULT '' CHECK (length(title) <= 100),
  user_id uuid REFERENCES users (id) ON DELETE SET NULL,
  active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX staff_user_idx ON staff (user_id) WHERE user_id IS NOT NULL;
CREATE INDEX staff_sort_idx ON staff (sort_order);

CREATE TABLE staff_services (
  staff_id uuid NOT NULL REFERENCES staff (id) ON DELETE CASCADE,
  service_id uuid NOT NULL REFERENCES services (id) ON DELETE CASCADE,
  PRIMARY KEY (staff_id, service_id)
);
CREATE INDEX staff_services_service_idx ON staff_services (service_id);

CREATE TABLE working_hours (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_id uuid NOT NULL REFERENCES staff (id) ON DELETE CASCADE,
  weekday integer NOT NULL CHECK (weekday BETWEEN 0 AND 6),
  start_minute integer NOT NULL,
  end_minute integer NOT NULL,
  CONSTRAINT working_hours_minutes_check CHECK (start_minute >= 0 AND end_minute <= 1440 AND start_minute < end_minute),
  CONSTRAINT working_hours_no_overlap EXCLUDE USING gist (staff_id WITH =, weekday WITH =, int4range(start_minute, end_minute) WITH &&)
);
CREATE INDEX working_hours_staff_idx ON working_hours (staff_id);

CREATE TABLE schedule_exceptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_id uuid REFERENCES staff (id) ON DELETE CASCADE,
  kind schedule_exception_kind NOT NULL,
  period tstzrange NOT NULL,
  note text NOT NULL DEFAULT '' CHECK (length(note) <= 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT schedule_exceptions_studio_wide_check CHECK (staff_id IS NOT NULL OR kind = 'off'),
  CONSTRAINT schedule_exceptions_period_check CHECK (
    NOT isempty(period) AND NOT lower_inf(period) AND NOT upper_inf(period) AND lower_inc(period) AND NOT upper_inc(period)
  )
);
CREATE INDEX schedule_exceptions_period_idx ON schedule_exceptions USING gist (period);

CREATE TABLE customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  phone text,
  email text,
  note text NOT NULL DEFAULT '',
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT customers_contact_check CHECK (phone IS NOT NULL OR email IS NOT NULL),
  CONSTRAINT customers_phone_check CHECK (phone ~ '^[+]?[0-9]{6,20}$'),
  CONSTRAINT customers_lengths_check CHECK (length(name) BETWEEN 1 AND 100 AND length(email) <= 254 AND length(note) <= 1000)
);
CREATE UNIQUE INDEX customers_phone_idx ON customers (phone) WHERE phone IS NOT NULL;
CREATE UNIQUE INDEX customers_email_idx ON customers (lower(email)) WHERE email IS NOT NULL;
CREATE INDEX customers_created_idx ON customers (created_at);

-- Services, staff and customers with bookings cannot be deleted (deactivate them instead).
CREATE TABLE bookings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  service_id uuid NOT NULL REFERENCES services (id),
  staff_id uuid NOT NULL REFERENCES staff (id),
  customer_id uuid NOT NULL REFERENCES customers (id),
  period tstzrange NOT NULL,
  blocked_period tstzrange NOT NULL,
  status booking_status NOT NULL,
  source booking_source NOT NULL,
  service_name text NOT NULL,
  price_amount integer NOT NULL CHECK (price_amount >= 0),
  currency text NOT NULL,
  note text NOT NULL DEFAULT '' CHECK (length(note) <= 1000),
  manage_token_hash text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT bookings_period_check CHECK (
    NOT isempty(period) AND NOT lower_inf(period) AND NOT upper_inf(period) AND lower_inc(period) AND NOT upper_inc(period)
    AND blocked_period @> period
  ),
  -- Two concurrent requests for the same staff member and time cannot both commit.
  CONSTRAINT bookings_no_overlap EXCLUDE USING gist (staff_id WITH =, blocked_period WITH &&) WHERE (status IN ('pending', 'confirmed'))
);
CREATE INDEX bookings_customer_idx ON bookings (customer_id);
CREATE INDEX bookings_period_idx ON bookings USING gist (period);

CREATE TABLE booking_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES bookings (id) ON DELETE CASCADE,
  type booking_event NOT NULL,
  from_status booking_status,
  to_status booking_status,
  from_period tstzrange,
  to_period tstzrange,
  from_staff_id uuid,
  to_staff_id uuid,
  actor_user_id uuid REFERENCES users (id) ON DELETE SET NULL,
  reason text NOT NULL DEFAULT '' CHECK (length(reason) <= 500),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX booking_events_booking_idx ON booking_events (booking_id, created_at);

CREATE TABLE booking_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES bookings (id) ON DELETE CASCADE,
  dedupe_key text NOT NULL UNIQUE,
  audience text NOT NULL CHECK (audience IN ('customer', 'admin')),
  kind text NOT NULL CHECK (kind IN ('created', 'received', 'confirmed', 'rescheduled', 'cancelled', 'reminder')),
  start_at timestamptz NOT NULL,
  previous_start_at timestamptz,
  due_at timestamptz NOT NULL DEFAULT now(),
  claimed_at timestamptz,
  sent_at timestamptz,
  skipped_at timestamptz,
  manage_token_encrypted text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT booking_notifications_audience_kind_check CHECK (
    audience = 'customer' AND kind <> 'created' OR audience = 'admin' AND kind NOT IN ('reminder', 'received')
  ),
  CONSTRAINT booking_notifications_manage_token_check CHECK (
    manage_token_encrypted IS NULL OR audience = 'customer' AND kind IN ('received', 'confirmed')
  )
);
CREATE INDEX booking_notifications_booking_idx ON booking_notifications (booking_id);
CREATE INDEX booking_notifications_due_idx ON booking_notifications (due_at) WHERE claimed_at IS NULL AND skipped_at IS NULL;

CREATE TABLE public_booking_recoveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid REFERENCES customers (id) ON DELETE CASCADE,
  contact_hash text NOT NULL,
  code_hash text NOT NULL,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  expires_at timestamptz NOT NULL,
  verified_at timestamptz,
  session_hash text UNIQUE,
  session_expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX public_booking_recoveries_contact_idx ON public_booking_recoveries (contact_hash, created_at);
CREATE INDEX public_booking_recoveries_expiry_idx ON public_booking_recoveries (expires_at);

CREATE TABLE assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  service_id uuid REFERENCES services (id) ON DELETE CASCADE,
  kind text NOT NULL,
  object_key text NOT NULL UNIQUE,
  url text NOT NULL,
  content_type text NOT NULL CHECK (content_type IN ('image/png', 'image/jpeg', 'image/webp')),
  size integer NOT NULL CHECK (size BETWEEN 1 AND 4194304),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT assets_kind_check CHECK (
    (kind IN ('logo', 'content-image') AND service_id IS NULL) OR (kind = 'service-image' AND service_id IS NOT NULL)
  )
);
CREATE INDEX assets_lookup_idx ON assets (kind, service_id, created_at);

CREATE TABLE public_rate_hits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  action text NOT NULL,
  key_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX public_rate_hits_key_idx ON public_rate_hits (action, key_hash, created_at);

CREATE TABLE audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id uuid REFERENCES users (id) ON DELETE SET NULL,
  action text NOT NULL,
  target_type text,
  target_id text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX audit_logs_created_idx ON audit_logs (created_at);

CREATE TABLE content_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('posts', 'products')),
  slug text NOT NULL CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' AND length(slug) <= 120),
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
  category text NOT NULL DEFAULT '' CHECK (length(category) <= 100),
  excerpt text NOT NULL DEFAULT '' CHECK (length(excerpt) <= 1000),
  body text NOT NULL DEFAULT '' CHECK (length(body) <= 50000),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  image_ids uuid[] NOT NULL DEFAULT '{}'::uuid[] CHECK (cardinality(image_ids) <= 12),
  price_amount integer NOT NULL DEFAULT 0,
  currency text NOT NULL DEFAULT 'TWD',
  material text NOT NULL DEFAULT '' CHECK (length(material) <= 200),
  dimensions text NOT NULL DEFAULT '' CHECK (length(dimensions) <= 200),
  production_time text NOT NULL DEFAULT '' CHECK (length(production_time) <= 200),
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT content_entries_price_check CHECK (price_amount >= 0 AND currency IN ('TWD', 'USD', 'JPY'))
);
CREATE UNIQUE INDEX content_entries_slug_idx ON content_entries (kind, slug);
CREATE INDEX content_entries_public_idx ON content_entries (kind, status, published_at);
