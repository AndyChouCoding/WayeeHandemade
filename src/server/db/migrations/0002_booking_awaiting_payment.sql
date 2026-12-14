-- A booking held while the customer pays online. PostgreSQL cannot use a new enum value in the
-- transaction that adds it, so the constraint that refers to it is in the next migration.
ALTER TYPE booking_status ADD VALUE IF NOT EXISTS 'awaiting_payment';
