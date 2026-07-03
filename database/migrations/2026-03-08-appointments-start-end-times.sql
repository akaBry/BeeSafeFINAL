ALTER TABLE appointments
  ADD COLUMN IF NOT EXISTS start_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS end_at TIMESTAMPTZ;

UPDATE appointments
SET
  start_at = COALESCE(start_at, scheduled_at),
  end_at = COALESCE(end_at, scheduled_at + interval '30 minutes')
WHERE start_at IS NULL OR end_at IS NULL;

ALTER TABLE appointments
  ALTER COLUMN start_at SET NOT NULL,
  ALTER COLUMN end_at SET NOT NULL;

CREATE INDEX IF NOT EXISTS appointments_facility_start_idx
  ON appointments (facility_id, start_at);
