import bcrypt from "bcrypt";
import { pool } from "./db";
import { validatePassword } from "./lib/passwordPolicy";

const ADMIN_EMAIL = "beesafeadmin@gmail.com";
const ADMIN_PASSWORD = "Test123*";

async function seedAdmin() {
  const passwordPolicy = validatePassword(ADMIN_PASSWORD);
  if (!passwordPolicy.ok) {
    console.error("Configured admin password does not meet password policy:", {
      reasons: passwordPolicy.reasons,
    });
    process.exitCode = 1;
    return;
  }

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    // Ensure there is a test facility to attach the admin to.
    const facilityLicenseId = "TEST-001";
    const facilityName = "BeeSafe Test Facility";

    let facilityId: string;

    const existingFacilityResult = await client.query(
      `
      SELECT id
      FROM facilities
      WHERE license_id = $1
      LIMIT 1
      `,
      [facilityLicenseId],
    );

    if (existingFacilityResult.rows.length > 0) {
      facilityId = existingFacilityResult.rows[0].id as string;
    } else {
      const facilityInsertResult = await client.query(
        `
        INSERT INTO facilities (facility_name, license_id)
        VALUES ($1, $2)
        RETURNING id
        `,
        [facilityName, facilityLicenseId],
      );
      facilityId = facilityInsertResult.rows[0].id as string;
    }

    const normalizedEmail = ADMIN_EMAIL.trim().toLowerCase();

    const salt = await bcrypt.genSalt(12);
    const passwordHash = await bcrypt.hash(ADMIN_PASSWORD, salt);
    // Keep seeding idempotent for this facility via the (facility_id, email) unique key.
    await client.query(
      `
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
      VALUES ($1, $2, $3, $4, 'ADMIN', $5, $6, now(), false)
      ON CONFLICT (facility_id, email) DO UPDATE
      SET
        first_name = EXCLUDED.first_name,
        last_name = EXCLUDED.last_name,
        role = 'ADMIN',
        password_hash = EXCLUDED.password_hash,
        password_salt = EXCLUDED.password_salt,
        email_verified_at = now(),
        must_change_password = false
      `,
      [facilityId, "BeeSafe", "Admin", normalizedEmail, passwordHash, salt],
    );

    console.log(
      `Ensured admin account ${normalizedEmail} exists for facility ${facilityLicenseId}.`,
    );

    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK").catch(() => null);
    console.error("Failed to seed admin account:", err);
    process.exitCode = 1;
  } finally {
    client.release();
    await pool.end();
  }
}

seedAdmin().catch((err) => {
  console.error("Unexpected error seeding admin account:", err);
  process.exitCode = 1;
});

