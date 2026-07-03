ALTER TABLE appointments
  ADD COLUMN IF NOT EXISTS transportation_required BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS transportation_notes TEXT;
