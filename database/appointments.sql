CREATE TABLE IF NOT EXISTS appointments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL REFERENCES facilities(id) ON DELETE CASCADE,
  patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  contact_email TEXT,
  manage_token_hash TEXT,
  manage_token_expires_at TIMESTAMPTZ,
  manage_link_sent_at TIMESTAMPTZ,
  room TEXT,
  reason TEXT,
  transportation_required BOOLEAN NOT NULL DEFAULT false,
  transportation_notes TEXT,
  contact_post_visit_notes TEXT,
  contact_post_visit_notes_submitted_at TIMESTAMPTZ,
  transportation_pickup_at TIMESTAMPTZ,
  scheduled_at TIMESTAMPTZ NOT NULL,
  start_at TIMESTAMPTZ NOT NULL,
  end_at TIMESTAMPTZ NOT NULL,
  reminder_minutes_before INTEGER NOT NULL DEFAULT 10,
  reminder_sent_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'UPCOMING' CHECK (status IN ('UPCOMING','COMING_SOON','IN_PROGRESS','COMPLETED','CANCELLED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS appointments_facility_scheduled_idx
  ON appointments (facility_id, scheduled_at);

CREATE INDEX IF NOT EXISTS appointments_facility_start_idx
  ON appointments (facility_id, start_at);

CREATE UNIQUE INDEX IF NOT EXISTS appointments_manage_token_hash_uq
  ON appointments (manage_token_hash)
  WHERE manage_token_hash IS NOT NULL;
