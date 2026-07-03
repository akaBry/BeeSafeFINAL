-- Insert facility (safe to run multiple times)
INSERT INTO facilities (facility_name, license_id)
VALUES ('Bee Rehab Center', 'LIC-12345')
ON CONFLICT (license_id) DO NOTHING;

-- Insert admin staff account (safe to run multiple times)
INSERT INTO staff_accounts (
  facility_id,
  first_name,
  last_name,
  email,
  role,
  password_hash,
  password_salt,
  email_verified_at,
  must_change_password
)
SELECT
  f.id,
  'Admin',
  'User',
  'admin@beerehab.com',
  'ADMIN',
  '$2b$10$5bVNKf6Sq4OfKd5j6iHFq.PjabmIZnhS3DrHDNcO8KgHaLwJJDTlm',
  '$2b$10$5bVNKf6Sq4OfKd5j6iHFq.',
  now(),          -- optional: mark as verified for demo
  false
FROM facilities f
WHERE f.license_id = 'LIC-12345'
ON CONFLICT (facility_id, email) DO UPDATE
SET
  first_name = EXCLUDED.first_name,
  last_name = EXCLUDED.last_name,
  role = EXCLUDED.role,
  password_hash = EXCLUDED.password_hash,
  password_salt = EXCLUDED.password_salt,
  email_verified_at = EXCLUDED.email_verified_at,
  must_change_password = EXCLUDED.must_change_password;