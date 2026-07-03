-- BeeSafe Database Schema
-- PostgreSQL v18

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Facilities
CREATE TABLE facilities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_name TEXT NOT NULL,
  license_id TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Staff accounts
CREATE TABLE staff_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL REFERENCES facilities(id) ON DELETE CASCADE,
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone_e164 TEXT,
  sms_opt_in BOOLEAN NOT NULL DEFAULT false,
  sms_confirmed_at TIMESTAMPTZ,
  role TEXT NOT NULL CHECK (role IN ('ADMIN','NURSE','CAREGIVER')),
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  email_verified_at TIMESTAMPTZ,
  must_change_password BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (facility_id, email)
);


-- Admin pre approved staff who can complete registration later
CREATE TABLE caregiver_invites (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL REFERENCES facilities(id) ON DELETE CASCADE,
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  email TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('NURSE','CAREGIVER')),
  invited_by_staff_account_id UUID REFERENCES staff_accounts(id) ON DELETE SET NULL,
  verification_token TEXT NOT NULL UNIQUE,
  token_expires_at TIMESTAMPTZ NOT NULL,
  claimed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (facility_id, email)
);


-- Patients
CREATE TABLE patients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL REFERENCES facilities(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  date_of_birth DATE,
  accessibility_needs JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Appointments
CREATE TABLE appointments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL REFERENCES facilities(id) ON DELETE CASCADE,
  patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  contact_email TEXT,
  manage_token_hash TEXT,
  manage_token_expires_at TIMESTAMPTZ,
  manage_link_sent_at TIMESTAMPTZ,
  location_type TEXT NOT NULL DEFAULT 'INTERNAL' CHECK (location_type IN ('INTERNAL','EXTERNAL')),
  external_address TEXT,
  room TEXT,
  reason TEXT,
  transportation_required BOOLEAN NOT NULL DEFAULT false,
  transportation_notes TEXT,
  transportation_pickup_at TIMESTAMPTZ,
  scheduled_at TIMESTAMPTZ NOT NULL,
  start_at TIMESTAMPTZ NOT NULL,
  end_at TIMESTAMPTZ NOT NULL,
  reminder_minutes_before INTEGER NOT NULL DEFAULT 10,
  reminder_sent_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'UPCOMING' CHECK (status IN ('UPCOMING','COMING_SOON','IN_PROGRESS','COMPLETED','CANCELLED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Patient assignments
CREATE TABLE patient_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL REFERENCES facilities(id) ON DELETE CASCADE,
  patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  staff_account_id UUID NOT NULL REFERENCES staff_accounts(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (patient_id, staff_account_id)
);

-- Sessions
CREATE TABLE sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_account_id UUID NOT NULL REFERENCES staff_accounts(id) ON DELETE CASCADE,
  session_token TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- In-app notifications
CREATE TABLE notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL REFERENCES facilities(id) ON DELETE CASCADE,
  staff_account_id UUID NOT NULL REFERENCES staff_accounts(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  related_type TEXT,
  related_id UUID,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX appointments_facility_scheduled_idx
  ON appointments (facility_id, scheduled_at);

CREATE INDEX appointments_facility_start_idx
  ON appointments (facility_id, start_at);

CREATE UNIQUE INDEX appointments_manage_token_hash_uq
  ON appointments (manage_token_hash)
  WHERE manage_token_hash IS NOT NULL;

CREATE INDEX notifications_staff_created_idx
  ON notifications (staff_account_id, created_at DESC);

CREATE INDEX notifications_staff_unread_idx
  ON notifications (staff_account_id)
  WHERE read_at IS NULL;
