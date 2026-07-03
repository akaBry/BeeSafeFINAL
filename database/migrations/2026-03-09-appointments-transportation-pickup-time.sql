ALTER TABLE appointments
  ADD COLUMN IF NOT EXISTS transportation_pickup_at TIMESTAMPTZ;
