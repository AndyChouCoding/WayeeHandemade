-- Group classes: courses, scheduled class sessions with seats, and the storefront's editable content.

-- Seats in the classroom, shared by every session that runs at the same time.
ALTER TABLE studio ADD COLUMN class_capacity integer NOT NULL DEFAULT 6 CHECK (class_capacity BETWEEN 1 AND 200);

CREATE TABLE courses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(slug) <= 100),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
  note text NOT NULL DEFAULT '' CHECK (length(note) <= 200),
  tags text[] NOT NULL DEFAULT '{}',
  description text NOT NULL DEFAULT '' CHECK (length(description) <= 5000),
  duration text NOT NULL DEFAULT '' CHECK (length(duration) <= 100),
  technique text NOT NULL DEFAULT '' CHECK (length(technique) <= 200),
  audience text NOT NULL DEFAULT '' CHECK (length(audience) <= 200),
  group_size text NOT NULL DEFAULT '' CHECK (length(group_size) <= 100),
  -- Per person. A whole-number price, or free text ("依作品而定") when price_amount is null.
  price_amount integer CHECK (price_amount BETWEEN 0 AND 10000000),
  price_text text NOT NULL DEFAULT '' CHECK (length(price_text) <= 100),
  image_ids uuid[] NOT NULL DEFAULT '{}',
  -- Listed under "許願課程": opened on request when enough people ask.
  wish boolean NOT NULL DEFAULT false,
  published boolean NOT NULL DEFAULT false,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX courses_sort_idx ON courses (sort_order, created_at);

CREATE TABLE class_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- fixed: one class at one time. open: choose a 90-minute slot and a craft. market: a fair, not bookable.
  kind text NOT NULL CHECK (kind IN ('fixed', 'open', 'market')),
  course_id uuid REFERENCES courses (id),
  title text NOT NULL DEFAULT '' CHECK (length(title) <= 100),
  period tstzrange NOT NULL,
  -- Overrides studio.class_capacity when set.
  capacity integer CHECK (capacity BETWEEN 1 AND 200),
  -- Seats taken outside this site (LINE, the previous website).
  reserved integer NOT NULL DEFAULT 0 CHECK (reserved BETWEEN 0 AND 200),
  -- Overrides the course's price when either is set.
  price_amount integer CHECK (price_amount BETWEEN 0 AND 10000000),
  price_text text NOT NULL DEFAULT '' CHECK (length(price_text) <= 100),
  -- Open sessions: [{"category": "鉤針編織", "courseIds": ["…"]}]
  choices jsonb NOT NULL DEFAULT '[]',
  featured boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'cancelled')),
  -- For the studio only.
  note text NOT NULL DEFAULT '' CHECK (length(note) <= 1000),
  -- Stable key of an imported session, so importing again updates it.
  import_key text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT class_sessions_period_check CHECK (
    NOT isempty(period) AND NOT lower_inf(period) AND NOT upper_inf(period) AND lower_inc(period) AND NOT upper_inc(period)
  ),
  CONSTRAINT class_sessions_name_check CHECK (course_id IS NOT NULL OR title <> '')
);
CREATE INDEX class_sessions_period_idx ON class_sessions USING gist (period);
CREATE INDEX class_sessions_course_idx ON class_sessions (course_id);

-- A booking is either a service with a staff member, or seats in a class session. Session bookings
-- have no staff member, so bookings_no_overlap never applies to them; seats are counted instead.
ALTER TABLE bookings ALTER COLUMN service_id DROP NOT NULL;
ALTER TABLE bookings ALTER COLUMN staff_id DROP NOT NULL;
ALTER TABLE bookings ADD COLUMN session_id uuid REFERENCES class_sessions (id);
ALTER TABLE bookings ADD COLUMN people integer NOT NULL DEFAULT 1 CHECK (people BETWEEN 1 AND 200);
ALTER TABLE bookings ADD COLUMN price_text text NOT NULL DEFAULT '' CHECK (length(price_text) <= 100);
ALTER TABLE bookings ADD COLUMN line_name text NOT NULL DEFAULT '' CHECK (length(line_name) <= 40);
ALTER TABLE bookings ADD CONSTRAINT bookings_target_check CHECK (
  (session_id IS NULL AND service_id IS NOT NULL AND staff_id IS NOT NULL)
  OR (session_id IS NOT NULL AND service_id IS NULL AND staff_id IS NULL)
);
CREATE INDEX bookings_session_idx ON bookings (session_id) WHERE session_id IS NOT NULL;

-- Home page, teachers and photo wall, edited in the admin (one row; shape checked by src/server/site.ts).
CREATE TABLE site_content (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  value jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
