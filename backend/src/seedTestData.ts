import bcrypt from "bcrypt";
import { pool } from "./db";

const ADMIN_EMAIL = "beesafeadmin@gmail.com";

type StaffRow = {
  id: string;
  facility_id: string;
};

async function seedTestData() {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    // Look up the admin to get the facility_id
    const adminResult = await client.query<StaffRow>(
      `
      SELECT id, facility_id
      FROM staff_accounts
      WHERE lower(email) = lower($1)
      LIMIT 1
      `,
      [ADMIN_EMAIL.toLowerCase()],
    );

    if (adminResult.rows.length === 0) {
      throw new Error(
        `Admin account with email ${ADMIN_EMAIL} not found. Run seed:admin first.`,
      );
    }

    const admin = adminResult.rows[0];
    const facilityId = admin.facility_id;

    // Seed 5 caregivers/nurses
    const caregiversSeed = [
      { firstName: "Alice", lastName: "Nurse", role: "NURSE" },
      { firstName: "Bob", lastName: "Caregiver", role: "CAREGIVER" },
      { firstName: "Carol", lastName: "Nurse", role: "NURSE" },
      { firstName: "Dave", lastName: "Caregiver", role: "CAREGIVER" },
      { firstName: "Eve", lastName: "Nurse", role: "NURSE" },
    ] as const;

    const defaultPassword = "Test123*";
    const salt = await bcrypt.genSalt(12);
    const passwordHash = await bcrypt.hash(defaultPassword, salt);

    const caregiverIds: string[] = [];

    for (const [index, seed] of caregiversSeed.entries()) {
      const email = `care${index + 1}@example.com`;
      const normalizedEmail = email.toLowerCase();

      const existing = await client.query<StaffRow>(
        `
        SELECT id, facility_id
        FROM staff_accounts
        WHERE facility_id = $1
          AND lower(email) = lower($2)
        LIMIT 1
        FOR UPDATE
        `,
        [facilityId, normalizedEmail],
      );

      if (existing.rows.length > 0) {
        const row = existing.rows[0];
        caregiverIds.push(row.id);

        await client.query(
          `
          UPDATE staff_accounts
          SET
            first_name = $2,
            last_name = $3,
            role = $4,
            password_hash = $5,
            password_salt = $6,
            email_verified_at = now(),
            must_change_password = false
          WHERE id = $1
          `,
          [
            row.id,
            seed.firstName,
            seed.lastName,
            seed.role,
            passwordHash,
            salt,
          ],
        );
      } else {
        const inserted = await client.query<{ id: string }>(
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
          VALUES ($1, $2, $3, $4, $5, $6, $7, now(), false)
          RETURNING id
          `,
          [
            facilityId,
            seed.firstName,
            seed.lastName,
            normalizedEmail,
            seed.role,
            passwordHash,
            salt,
          ],
        );

        caregiverIds.push(inserted.rows[0].id);
      }
    }

    // Seed 10 patients and assign each to a caregiver/nurse (round-robin)
    type PatientRow = { id: string };

    const patientSeedNames = [
      "John Doe",
      "Jane Smith",
      "Michael Johnson",
      "Emily Davis",
      "William Brown",
      "Olivia Wilson",
      "James Taylor",
      "Sophia Anderson",
      "Benjamin Thomas",
      "Charlotte Martinez",
    ];

    const patients: PatientRow[] = [];

    for (const fullName of patientSeedNames) {
      const existing = await client.query<PatientRow>(
        `
        SELECT id
        FROM patients
        WHERE facility_id = $1
          AND full_name = $2
        LIMIT 1
        FOR UPDATE
        `,
        [facilityId, fullName],
      );

      if (existing.rows.length > 0) {
        patients.push(existing.rows[0]);
      } else {
        const inserted = await client.query<PatientRow>(
          `
          INSERT INTO patients (
            facility_id,
            full_name,
            date_of_birth,
            accessibility_needs
          )
          VALUES ($1, $2, $3, '{}'::jsonb)
          RETURNING id
          `,
          [facilityId, fullName, "1970-01-01"],
        );
        patients.push(inserted.rows[0]);
      }
    }

    // Assign each patient to exactly one caregiver (round-robin).
    // Clear previous assignments for these patients so reruns remain deterministic.
    await client.query(
      `
      DELETE FROM patient_assignments
      WHERE facility_id = $1
        AND patient_id = ANY($2::uuid[])
      `,
      [facilityId, patients.map((p) => p.id)],
    );

    for (const [index, patient] of patients.entries()) {
      const caregiverId = caregiverIds[index % caregiverIds.length];

      await client.query(
        `
        INSERT INTO patient_assignments (facility_id, patient_id, staff_account_id)
        VALUES ($1, $2, $3)
        ON CONFLICT (patient_id, staff_account_id) DO NOTHING
        `,
        [facilityId, patient.id, caregiverId],
      );
    }

    // Seed appointments for each patient (1-2 appointments per patient).
    // We first clear prior seeded appointments identified by reason/contact to avoid duplicates.
    await client.query(
      `
      DELETE FROM appointments
      WHERE facility_id = $1
        AND patient_id = ANY($2::uuid[])
        AND reason = 'Routine checkup'
        AND contact_email = 'contact@example.com'
      `,
      [facilityId, patients.map((p) => p.id)],
    );

    const now = new Date();

    for (const [index, patient] of patients.entries()) {
      const dayOffset = index; // spread over days

      const createAppointment = async (extraHours: number) => {
        const start = new Date(
          now.getFullYear(),
          now.getMonth(),
          now.getDate() + dayOffset,
          9 + extraHours,
          0,
          0,
        );
        const end = new Date(start.getTime() + 60 * 60 * 1000);

        await client.query(
          `
          INSERT INTO appointments (
            facility_id,
            patient_id,
            contact_email,
            location_type,
            room,
            reason,
            transportation_required,
            transportation_notes,
            transportation_pickup_at,
            scheduled_at,
            start_at,
            end_at,
            reminder_minutes_before,
            status
          )
          VALUES (
            $1,
            $2,
            $3,
            'INTERNAL',
            $4,
            $5,
            false,
            NULL,
            NULL,
            $6,
            $7,
            $8,
            10,
            'UPCOMING'
          )
          `,
          [
            facilityId,
            patient.id,
            "contact@example.com",
            `Room ${100 + index}`,
            "Routine checkup",
            start.toISOString(),
            start.toISOString(),
            end.toISOString(),
          ],
        );
      };

      // Always create at least one appointment
      await createAppointment(0);

      // For half of the patients, create a second appointment later in the day
      if (index % 2 === 0) {
        await createAppointment(2);
      }
    }

    await client.query("COMMIT");
    console.log("Seeded caregivers, patients, and appointments test data.");
  } catch (err) {
    await client.query("ROLLBACK").catch(() => null);
    console.error("Failed to seed test data:", err);
    process.exitCode = 1;
  } finally {
    client.release();
    await pool.end();
  }
}

seedTestData().catch((err) => {
  console.error("Unexpected error in seedTestData:", err);
  process.exitCode = 1;
});

