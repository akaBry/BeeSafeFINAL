ALTER TABLE appointments
  ADD COLUMN IF NOT EXISTS reminder_minutes_before INTEGER NOT NULL DEFAULT 10,
  ADD COLUMN IF NOT EXISTS reminder_sent_at TIMESTAMPTZ;

ALTER TABLE appointments
  ALTER COLUMN status SET DEFAULT 'UPCOMING';

ALTER TABLE appointments
  DROP CONSTRAINT IF EXISTS appointments_status_check;

ALTER TABLE appointments
  ADD CONSTRAINT appointments_status_check
  CHECK (status IN ('UPCOMING','COMING_SOON','IN_PROGRESS','COMPLETED','CANCELLED'));
