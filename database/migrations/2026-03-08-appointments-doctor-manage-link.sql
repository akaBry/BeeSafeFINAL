ALTER TABLE appointments
  ADD COLUMN IF NOT EXISTS contact_email TEXT,
  ADD COLUMN IF NOT EXISTS manage_token_hash TEXT,
  ADD COLUMN IF NOT EXISTS manage_token_expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS manage_link_sent_at TIMESTAMPTZ;

CREATE UNIQUE INDEX IF NOT EXISTS appointments_manage_token_hash_uq
  ON appointments (manage_token_hash)
  WHERE manage_token_hash IS NOT NULL;
