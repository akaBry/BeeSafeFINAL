ALTER TABLE appointments
  ADD COLUMN IF NOT EXISTS contact_post_visit_notes TEXT,
  ADD COLUMN IF NOT EXISTS contact_post_visit_notes_submitted_at TIMESTAMPTZ;
