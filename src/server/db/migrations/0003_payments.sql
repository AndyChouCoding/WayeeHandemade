-- A booking awaiting payment holds its time like pending and confirmed ones.
ALTER TABLE bookings DROP CONSTRAINT bookings_no_overlap;
ALTER TABLE bookings ADD CONSTRAINT bookings_no_overlap
  EXCLUDE USING gist (staff_id WITH =, blocked_period WITH &&) WHERE (status IN ('pending', 'confirmed', 'awaiting_payment'));

-- One online payment per booking (LINE Pay). Amounts are whole TWD, like bookings.price_amount.
CREATE TABLE payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL UNIQUE REFERENCES bookings (id) ON DELETE CASCADE,
  provider text NOT NULL DEFAULT 'linepay' CHECK (provider IN ('linepay')),
  -- Our order id: random and unguessable, it appears in LINE Pay's redirect URLs.
  order_id text NOT NULL UNIQUE CHECK (order_id ~ '^[A-Za-z0-9_-]{16,64}$'),
  -- LINE Pay's 19-digit transaction id, kept as text (beyond JavaScript's safe integers).
  transaction_id text UNIQUE CHECK (transaction_id ~ '^[0-9]{1,20}$'),
  amount integer NOT NULL CHECK (amount > 0),
  currency text NOT NULL,
  status text NOT NULL CHECK (status IN ('requested', 'paid', 'failed', 'cancelled', 'expired')),
  refunded_amount integer NOT NULL DEFAULT 0,
  -- An unpaid hold ends here; the booking is then cancelled and its time released.
  expires_at timestamptz NOT NULL,
  -- Set before calling LINE Pay's Confirm API: from then on only reconciliation may end the hold.
  confirm_attempted_at timestamptz,
  paid_at timestamptz,
  failure_code text CHECK (length(failure_code) <= 20),
  -- The studio decided not to refund (more of) a cancelled booking's payment.
  refund_closed_at timestamptz,
  -- AES-256-GCM sealed management token, for the confirmation email once paid; cleared then.
  manage_token_encrypted text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT payments_refunded_check CHECK (refunded_amount >= 0 AND refunded_amount <= amount),
  CONSTRAINT payments_paid_check CHECK ((status = 'paid') = (paid_at IS NOT NULL))
);
CREATE INDEX payments_open_idx ON payments (expires_at) WHERE status = 'requested';

CREATE TABLE payment_refunds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id uuid NOT NULL REFERENCES payments (id) ON DELETE CASCADE,
  amount integer NOT NULL CHECK (amount > 0),
  reason text NOT NULL DEFAULT '' CHECK (length(reason) <= 500),
  refund_transaction_id text CHECK (refund_transaction_id ~ '^[0-9]{1,20}$'),
  actor_user_id uuid REFERENCES users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX payment_refunds_payment_idx ON payment_refunds (payment_id, created_at);
