ALTER TABLE appointments
  ADD COLUMN IF NOT EXISTS location_type TEXT NOT NULL DEFAULT 'INTERNAL',
  ADD COLUMN IF NOT EXISTS external_address TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'appointments_location_type_check'
  ) THEN
    ALTER TABLE appointments
      ADD CONSTRAINT appointments_location_type_check
      CHECK (location_type IN ('INTERNAL', 'EXTERNAL'));
  END IF;
END $$;
