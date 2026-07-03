ALTER TABLE users
  ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMPTZ;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT false;

UPDATE users
SET email_verified_at = COALESCE(email_verified_at, created_at),
    must_change_password = false
WHERE email_verified_at IS NULL;

CREATE TABLE IF NOT EXISTS caregiver_invites (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL REFERENCES facilities(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('NURSE','CAREGIVER')),
  invited_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  verification_token TEXT NOT NULL UNIQUE,
  token_expires_at TIMESTAMPTZ NOT NULL,
  claimed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (facility_id, email)
);

ALTER TABLE caregiver_invites
  ADD COLUMN IF NOT EXISTS verification_token TEXT;

ALTER TABLE caregiver_invites
  ADD COLUMN IF NOT EXISTS token_expires_at TIMESTAMPTZ;

UPDATE caregiver_invites
SET verification_token = encode(gen_random_bytes(24), 'hex')
WHERE verification_token IS NULL;

ALTER TABLE caregiver_invites
  ALTER COLUMN verification_token SET NOT NULL;

UPDATE caregiver_invites
SET token_expires_at = now() + interval '48 hours'
WHERE token_expires_at IS NULL;

ALTER TABLE caregiver_invites
  ALTER COLUMN token_expires_at SET NOT NULL;
