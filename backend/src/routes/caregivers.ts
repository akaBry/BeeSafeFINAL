import { Router } from "express";
import bcrypt from "bcrypt";
import { pool } from "../db";
import { requireAuth } from "../middleware/requireAuth";
import {
  generateTemporaryPassword,
  generateVerificationToken,
  sendCaregiverInviteEmail,
} from "../utils/caregiverInvite";

const router = Router();

function splitFullName(fullName?: string): { firstName: string; lastName: string } {
  const trimmed = (fullName ?? "").trim();
  if (!trimmed) return { firstName: "", lastName: "" };

  const parts = trimmed.split(/\s+/);
  if (parts.length === 1) return { firstName: parts[0], lastName: "" };

  return {
    firstName: parts.slice(0, -1).join(" "),
    lastName: parts[parts.length - 1],
  };
}

router.get("/:caregiverId", requireAuth, async (req: any, res) => {
  const user = req.user as { role: string; facility_id: string };
  if (user.role !== "ADMIN") {
    return res.status(403).json({ error: "Forbidden" });
  }

  const { caregiverId } = req.params as { caregiverId: string };
  if (!caregiverId) {
    return res.status(400).json({ error: "Caregiver ID is required" });
  }

  try {
    const result = await pool.query(
      `
      SELECT *
      FROM (
        SELECT
          sa.id,
          concat_ws(' ', sa.first_name, sa.last_name) AS full_name,
          sa.email,
          sa.role,
          CASE
            WHEN sa.email_verified_at IS NULL THEN 'INVITED'::text
            ELSE 'ACTIVE'::text
          END AS status,
          sa.created_at
        FROM staff_accounts sa
        WHERE sa.facility_id = $1
          AND sa.id = $2
          AND sa.role IN ('NURSE', 'CAREGIVER')

        UNION ALL

        SELECT
          ci.id,
          concat_ws(' ', ci.first_name, ci.last_name) AS full_name,
          ci.email,
          ci.role,
          'INVITED'::text AS status,
          ci.created_at
        FROM caregiver_invites ci
        WHERE ci.facility_id = $1
          AND ci.id = $2
          AND ci.claimed_at IS NULL
          AND NOT EXISTS (
            SELECT 1
            FROM staff_accounts sa
            WHERE sa.facility_id = ci.facility_id
              AND lower(sa.email) = lower(ci.email)
          )
      ) caregiver_profile
      LIMIT 1
      `,
      [user.facility_id, caregiverId],
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ error: "Caregiver not found" });
    }

    return res.json({ ok: true, caregiver: result.rows[0] });
  } catch (err) {
    console.error("Get caregiver profile error:", err);
    return res.status(500).json({ error: "Failed to load caregiver profile" });
  }
});

// Admin-only: list patients linked via patient_assignments for this staff account.
router.get("/:caregiverId/patients", requireAuth, async (req: any, res) => {
  const user = req.user as { role: string; facility_id: string };
  if (user.role !== "ADMIN") {
    return res.status(403).json({ error: "Forbidden" });
  }

  const { caregiverId } = req.params as { caregiverId: string };
  if (!caregiverId) {
    return res.status(400).json({ error: "Caregiver ID is required" });
  }

  try {
    const caregiverResult = await pool.query(
      `
      SELECT id
      FROM staff_accounts
      WHERE facility_id = $1
        AND id = $2
        AND role IN ('NURSE', 'CAREGIVER')
      LIMIT 1
      `,
      [user.facility_id, caregiverId],
    );

    if (caregiverResult.rows.length === 0) {
      return res.status(404).json({ error: "Caregiver not found" });
    }

    // Scoped to facility so admins cannot read other facilities' data.
    const result = await pool.query(
      `
      SELECT p.id, p.full_name, p.date_of_birth, pa.created_at AS assigned_at
      FROM patient_assignments pa
      JOIN patients p ON p.id = pa.patient_id
      WHERE pa.facility_id = $1
        AND pa.staff_account_id = $2
      ORDER BY pa.created_at DESC
      `,
      [user.facility_id, caregiverId],
    );

    return res.json({ ok: true, patients: result.rows });
  } catch (err) {
    console.error("List caregiver assigned patients error:", err);
    return res.status(500).json({ error: "Failed to load assigned patients" });
  }
});

// Reassign patients from one caregiver to another.
// Only admins can do this, and they must specify the target caregiver ID.
router.post("/:caregiverId/transfer-patients", requireAuth, async (req: any, res) => {
  const user = req.user as { role: string; facility_id: string };
  if (user.role !== "ADMIN") {
    return res.status(403).json({ error: "Forbidden" });
  }

  const { caregiverId } = req.params as { caregiverId: string };
  const { targetStaffAccountId } = req.body as { targetStaffAccountId?: string };
  if (!caregiverId || !targetStaffAccountId || typeof targetStaffAccountId !== "string") {
    return res.status(400).json({ error: "caregiverId and targetStaffAccountId are required" });
  }

  const targetId = targetStaffAccountId.trim();
  if (targetId === caregiverId) {
    return res.status(400).json({ error: "Target staff must be different from the staff you are transferring from" });
  }
  // Validate that the target caregiver exists and is a valid caregiver/nurse in this facility.
  try {
    const staffCheck = await pool.query(
      `
      SELECT id FROM staff_accounts
      WHERE facility_id = $1 AND id = $2 AND role IN ('NURSE', 'CAREGIVER')
      `,
      [user.facility_id, caregiverId],
    );
    if (staffCheck.rows.length === 0) {
      return res.status(404).json({ error: "Caregiver not found or not a staff account" });
    }

    const targetCheck = await pool.query(
      `
      SELECT id FROM staff_accounts
      WHERE facility_id = $1 AND id = $2 AND role IN ('NURSE', 'CAREGIVER')
      `,
      [user.facility_id, targetId],
    );
    if (targetCheck.rows.length === 0) {
      return res.status(400).json({ error: "Target staff not found or not a valid caregiver/nurse in this facility" });
    }

    // Update the patient assignments to the new caregiver.
    const updateResult = await pool.query(
      `
      UPDATE patient_assignments
      SET staff_account_id = $1
      WHERE facility_id = $2 AND staff_account_id = $3
      RETURNING patient_id
      `,
      [targetId, user.facility_id, caregiverId],
    );

    return res.json({
      ok: true,
      transferredCount: updateResult.rowCount ?? 0,
      message: `Transferred ${updateResult.rowCount ?? 0} patient(s) to the selected staff.`,
    });
  } catch (err) {
    console.error("Transfer patients error:", err);
    return res.status(500).json({ error: "Failed to transfer patients" });
  }
});

// Admin-only: delete a caregiver (staff account or invite) and all their patient assignments.
router.delete("/:caregiverId", requireAuth, async (req: any, res) => {
  const user = req.user as { role: string; facility_id: string };
  if (user.role !== "ADMIN") {
    return res.status(403).json({ error: "Forbidden" });
  }

  const { caregiverId } = req.params as { caregiverId: string };
  if (!caregiverId) {
    return res.status(400).json({ error: "Caregiver ID is required" });
  }

  try {
    const staffRow = await pool.query(
      `
      SELECT id, email FROM staff_accounts
      WHERE facility_id = $1 AND id = $2 AND role IN ('NURSE', 'CAREGIVER')
      LIMIT 1
      `,
      [user.facility_id, caregiverId],
    );

    if (staffRow.rows.length > 0) {
      const staff = staffRow.rows[0] as { id: string; email?: string };
      const staffEmail = staff.email ?? null;
      const assignmentCount = await pool.query(
        `
        SELECT COUNT(*) AS count FROM patient_assignments
        WHERE facility_id = $1 AND staff_account_id = $2
        `,
        [user.facility_id, caregiverId],
      );
      const count = parseInt(
        String((assignmentCount.rows[0] as { count: string }).count),
        10,
      );
      if (count > 0) {
        return res.status(400).json({
          error: "Cannot delete staff with assigned patients. Transfer all patients to another staff member first.",
          assignedPatientCount: count,
        });
      }

      await pool.query("DELETE FROM patient_assignments WHERE facility_id = $1 AND staff_account_id = $2", [
        user.facility_id,
        caregiverId,
      ]);
      await pool.query("DELETE FROM staff_accounts WHERE id = $1 AND facility_id = $2", [
        caregiverId,
        user.facility_id,
      ]);
      if (staffEmail) {
        await pool.query(
          "DELETE FROM caregiver_invites WHERE facility_id = $1 AND lower(email) = lower($2)",
          [user.facility_id, staffEmail],
        );
      }
      return res.json({ ok: true, message: "Staff member removed." });
    }

    const inviteRow = await pool.query(
      `
      SELECT id FROM caregiver_invites
      WHERE facility_id = $1 AND id = $2 AND claimed_at IS NULL
      LIMIT 1
      `,
      [user.facility_id, caregiverId],
    );

    if (inviteRow.rows.length > 0) {
      await pool.query("DELETE FROM caregiver_invites WHERE id = $1 AND facility_id = $2", [
        caregiverId,
        user.facility_id,
      ]);
      return res.json({ ok: true, message: "Invitation removed." });
    }

    return res.status(404).json({ error: "Caregiver or invitation not found" });
  } catch (err) {
    console.error("Delete caregiver error:", err);
    return res.status(500).json({ error: "Failed to delete caregiver" });
  }
});

// Update caregiver (staff account or invite) full name and email
router.patch("/:caregiverId", requireAuth, async (req: any, res) => {
  const user = req.user as { sub: string; role: string; facility_id: string };
  if (user.role !== "ADMIN") {
    return res.status(403).json({ error: "Forbidden" });
  }

  const { caregiverId } = req.params as { caregiverId: string };
  const { fullName, firstName, lastName, email } = req.body as { fullName?: string; firstName?: string; lastName?: string; email?: string };
  if (!caregiverId) return res.status(400).json({ error: "Caregiver ID is required" });
  if (!fullName && !firstName && !lastName && !email) return res.status(400).json({ error: "Nothing to update" });

  const names = firstName || lastName ? { firstName: (firstName ?? "").trim(), lastName: (lastName ?? "").trim() } : splitFullName(fullName);
  const normalizedEmail = email?.trim().toLowerCase() ?? null;

  const displayName = `${names.firstName} ${names.lastName}`.trim();
  const client = await pool.connect();
  let inviteEmailPayload:
    | {
        caregiverEmail: string;
        caregiverName: string;
        facilityName: string | null;
        verificationToken: string;
        temporaryPassword: string;
      }
    | null = null;

  try {
    await client.query("BEGIN");

    const facilityResult = await client.query(
      "SELECT facility_name FROM facilities WHERE id = $1 LIMIT 1",
      [user.facility_id],
    );
    const facilityName = (facilityResult.rows[0] as { facility_name?: string } | undefined)
      ?.facility_name ?? null;

    // check if this is an existing staff account
    const staffRow = await client.query(
      `
      SELECT id, email, role, email_verified_at
      FROM staff_accounts
      WHERE facility_id = $1 AND id = $2
      LIMIT 1
      `,
      [user.facility_id, caregiverId],
    );

    if (staffRow.rows.length > 0) {
      const staff = staffRow.rows[0] as {
        id: string;
        email: string;
        role: "NURSE" | "CAREGIVER" | "ADMIN";
        email_verified_at: string | null;
      };

      // prevent changing to an email that's already used by another staff in facility
      if (normalizedEmail) {
        const conflict = await client.query(
          `SELECT id FROM staff_accounts WHERE facility_id = $1 AND lower(email) = lower($2) AND id <> $3 LIMIT 1`,
          [user.facility_id, normalizedEmail, caregiverId],
        );
        if (conflict.rows.length > 0) {
          await client.query("ROLLBACK");
          return res.status(409).json({ error: "Email already in use by another staff account" });
        }
      }

      await client.query(
        `UPDATE staff_accounts SET first_name = $1, last_name = $2${normalizedEmail ? ", email = $3" : ""} WHERE id = $4 AND facility_id = $5`,
        normalizedEmail
          ? [names.firstName, names.lastName, normalizedEmail, caregiverId, user.facility_id]
          : [names.firstName, names.lastName, caregiverId, user.facility_id],
      );

      // If this caregiver is still invited (not verified), regenerate invite credentials and resend.
      if (staff.email_verified_at === null) {
        const finalEmail = normalizedEmail ?? staff.email;
        const temporaryPassword = generateTemporaryPassword();
        const verificationToken = generateVerificationToken();
        const salt = await bcrypt.genSalt(12);
        const passwordHash = await bcrypt.hash(temporaryPassword, salt);

        await client.query(
          `
          UPDATE staff_accounts
          SET password_hash = $1,
              password_salt = $2,
              must_change_password = true,
              email_verified_at = NULL
          WHERE id = $3 AND facility_id = $4
          `,
          [passwordHash, salt, caregiverId, user.facility_id],
        );

        await client.query(
          `
          INSERT INTO caregiver_invites (
            facility_id,
            first_name,
            last_name,
            email,
            role,
            invited_by_staff_account_id,
            verification_token,
            token_expires_at,
            claimed_at,
            created_at
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, now() + interval '48 hours', NULL, now())
          ON CONFLICT (facility_id, email)
          DO UPDATE SET
            first_name = EXCLUDED.first_name,
            last_name = EXCLUDED.last_name,
            role = EXCLUDED.role,
            invited_by_staff_account_id = EXCLUDED.invited_by_staff_account_id,
            verification_token = EXCLUDED.verification_token,
            token_expires_at = EXCLUDED.token_expires_at,
            claimed_at = NULL,
            created_at = now()
          `,
          [
            user.facility_id,
            names.firstName,
            names.lastName,
            finalEmail,
            staff.role,
            user.sub,
            verificationToken,
          ],
        );

        inviteEmailPayload = {
          caregiverEmail: finalEmail,
          caregiverName: displayName,
          facilityName,
          verificationToken,
          temporaryPassword,
        };
      }

      await client.query("COMMIT");

      if (inviteEmailPayload) {
        const emailResult = await sendCaregiverInviteEmail(inviteEmailPayload);
        return res.json({
          ok: true,
          message: "Staff account updated and invitation email sent",
          email_sent: emailResult.sent,
        });
      }

      return res.json({ ok: true, message: "Staff account updated" });
    }

    // otherwise check invites
    const inviteRow = await client.query(
      `
      SELECT id, email, role
      FROM caregiver_invites
      WHERE facility_id = $1 AND id = $2
      LIMIT 1
      `,
      [user.facility_id, caregiverId],
    );
    if (inviteRow.rows.length > 0) {
      const invite = inviteRow.rows[0] as {
        id: string;
        email: string;
        role: "NURSE" | "CAREGIVER";
      };

      if (normalizedEmail) {
        const conflict = await client.query(
          `SELECT id FROM caregiver_invites WHERE facility_id = $1 AND lower(email) = lower($2) AND id <> $3 LIMIT 1`,
          [user.facility_id, normalizedEmail, caregiverId],
        );
        if (conflict.rows.length > 0) {
          await client.query("ROLLBACK");
          return res.status(409).json({ error: "Email already in use by another invite" });
        }
      }

      const finalEmail = normalizedEmail ?? invite.email;
      const temporaryPassword = generateTemporaryPassword();
      const verificationToken = generateVerificationToken();
      const salt = await bcrypt.genSalt(12);
      const passwordHash = await bcrypt.hash(temporaryPassword, salt);

      const existingUserResult = await client.query(
        `
        SELECT id, role, email_verified_at
        FROM staff_accounts
        WHERE facility_id = $1
          AND lower(email) = lower($2)
        LIMIT 1
        FOR UPDATE
        `,
        [user.facility_id, finalEmail],
      );
      const existingUser = existingUserResult.rows[0] as
        | { id: string; role: string; email_verified_at: string | null }
        | undefined;

      if (existingUser?.role === "ADMIN") {
        await client.query("ROLLBACK");
        return res.status(409).json({ error: "Email already in use by an administrator account" });
      }

      if (
        existingUser &&
        existingUser.role !== "ADMIN" &&
        existingUser.email_verified_at
      ) {
        await client.query("ROLLBACK");
        return res.status(409).json({ error: "This caregiver is already active in your facility" });
      }

      if (existingUser) {
        await client.query(
          `
          UPDATE staff_accounts
          SET first_name = $1,
              last_name = $2,
              role = $3,
              password_hash = $4,
              password_salt = $5,
              must_change_password = true,
              email_verified_at = NULL
          WHERE id = $6
          `,
          [
            names.firstName,
            names.lastName,
            invite.role,
            passwordHash,
            salt,
            existingUser.id,
          ],
        );
      } else {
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
            must_change_password,
            email_verified_at
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, true, NULL)
          `,
          [
            user.facility_id,
            names.firstName,
            names.lastName,
            finalEmail,
            invite.role,
            passwordHash,
            salt,
          ],
        );
      }

      await client.query(
        `
        UPDATE caregiver_invites
        SET first_name = $1,
            last_name = $2,
            email = $3,
            invited_by_staff_account_id = $4,
            verification_token = $5,
            token_expires_at = now() + interval '48 hours',
            claimed_at = NULL,
            created_at = now()
        WHERE id = $6 AND facility_id = $7
        `,
        [
          names.firstName,
          names.lastName,
          finalEmail,
          user.sub,
          verificationToken,
          caregiverId,
          user.facility_id,
        ],
      );

      inviteEmailPayload = {
        caregiverEmail: finalEmail,
        caregiverName: displayName,
        facilityName,
        verificationToken,
        temporaryPassword,
      };

      await client.query("COMMIT");

      const emailResult = await sendCaregiverInviteEmail(inviteEmailPayload);

      return res.json({
        ok: true,
        message: "Invitation updated and invitation email sent",
        email_sent: emailResult.sent,
      });
    }

    await client.query("ROLLBACK");

    return res.status(404).json({ error: "Caregiver or invitation not found" });
  } catch (err) {
    await client.query("ROLLBACK").catch(() => null);
    console.error("Update caregiver error:", err);
    return res.status(500).json({ error: "Failed to update caregiver" });
  } finally {
    client.release();
  }
});

router.get("/", requireAuth, async (req: any, res) => {
  const user = req.user as { role: string; facility_id: string };
  if (user.role !== "ADMIN") {
    return res.status(403).json({ error: "Forbidden" });
  }

  try {
    const result = await pool.query(
      `
      SELECT
        sa.id,
        concat_ws(' ', sa.first_name, sa.last_name) AS full_name,
        sa.email,
        sa.role,
        CASE
          WHEN sa.email_verified_at IS NULL THEN 'INVITED'::text
          ELSE 'ACTIVE'::text
        END AS status,
        sa.created_at
      FROM staff_accounts sa
      WHERE sa.facility_id = $1
        AND sa.role IN ('NURSE', 'CAREGIVER')

      UNION ALL

      SELECT
        ci.id,
        concat_ws(' ', ci.first_name, ci.last_name) AS full_name,
        ci.email,
        ci.role,
        'INVITED'::text AS status,
        ci.created_at
      FROM caregiver_invites ci
      WHERE ci.facility_id = $1
        AND ci.claimed_at IS NULL
        AND NOT EXISTS (
          SELECT 1
          FROM staff_accounts sa
          WHERE sa.facility_id = ci.facility_id
            AND lower(sa.email) = lower(ci.email)
        )

      ORDER BY created_at DESC
      `,
      [user.facility_id],
    );

    return res.json({ ok: true, caregivers: result.rows });
  } catch (err) {
    console.error("List caregivers error:", err);
    return res.status(500).json({ error: "Failed to load caregivers" });
  }
});

router.post("/invitations", requireAuth, async (req: any, res) => {
  const user = req.user as { sub: string; role: string; facility_id: string };
  if (user.role !== "ADMIN") {
    return res.status(403).json({ error: "Forbidden" });
  }

  const { firstName, lastName, fullName, email, role } = req.body as {
    firstName?: string;
    lastName?: string;
    fullName?: string;
    email?: string;
    role?: string;
  };

  const fallback = splitFullName(fullName);
  const normalizedFirstName = (firstName ?? fallback.firstName).trim();
  const normalizedLastName = (lastName ?? fallback.lastName).trim();
  const normalizedRole = role?.toUpperCase();
  const normalizedEmail = email?.trim().toLowerCase();
  const displayName = `${normalizedFirstName} ${normalizedLastName}`.trim();

  if (
    !normalizedFirstName ||
    !normalizedLastName ||
    !normalizedEmail ||
    !normalizedRole
  ) {
    return res
      .status(400)
      .json({ error: "First name, last name, email, and role are required" });
  }

  if (!["NURSE", "CAREGIVER"].includes(normalizedRole)) {
    return res.status(400).json({ error: "Role must be NURSE or CAREGIVER" });
  }

  const temporaryPassword = generateTemporaryPassword();
  const verificationToken = generateVerificationToken();
  const salt = await bcrypt.genSalt(12);
  const passwordHash = await bcrypt.hash(temporaryPassword, salt);
  const client = await pool.connect();

  let facilityName: string | null = null;
  try {
    await client.query("BEGIN");

    const facilityResult = await client.query(
      "SELECT facility_name FROM facilities WHERE id = $1 LIMIT 1",
      [user.facility_id],
    );
    facilityName = facilityResult.rows[0]?.facility_name ?? null;

    const existingUserResult = await client.query(
      `
      SELECT id, role, email_verified_at
      FROM staff_accounts
      WHERE facility_id = $1
        AND lower(email) = lower($2)
      LIMIT 1
      FOR UPDATE
      `,
      [user.facility_id, normalizedEmail],
    );

    const existingUser = existingUserResult.rows[0] as
      | { id: string; role: string; email_verified_at: string | null }
      | undefined;

    if (existingUser?.role === "ADMIN") {
      await client.query("ROLLBACK");
      return res.status(409).json({
        error: "This email is already assigned to an administrator account",
      });
    }

    if (
      existingUser &&
      existingUser.role !== "ADMIN" &&
      existingUser.email_verified_at
    ) {
      await client.query("ROLLBACK");
      return res.status(409).json({
        error: "This caregiver is already active in your facility",
      });
    }

    if (existingUser) {
      await client.query(
        `
        UPDATE staff_accounts
        SET first_name = $1,
            last_name = $2,
            role = $3,
            password_hash = $4,
            password_salt = $5,
            must_change_password = true,
            email_verified_at = NULL
        WHERE id = $6
        `,
        [
          normalizedFirstName,
          normalizedLastName,
          normalizedRole,
          passwordHash,
          salt,
          existingUser.id,
        ],
      );
    } else {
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
          must_change_password,
          email_verified_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, true, NULL)
        `,
        [
          user.facility_id,
          normalizedFirstName,
          normalizedLastName,
          normalizedEmail,
          normalizedRole,
          passwordHash,
          salt,
        ],
      );
    }

    const inviteResult = await client.query(
      `
      INSERT INTO caregiver_invites (
        facility_id,
        first_name,
        last_name,
        email,
        role,
        invited_by_staff_account_id,
        verification_token,
        token_expires_at,
        claimed_at,
        created_at
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, now() + interval '48 hours', NULL, now())
      ON CONFLICT (facility_id, email)
      DO UPDATE SET
        first_name = EXCLUDED.first_name,
        last_name = EXCLUDED.last_name,
        role = EXCLUDED.role,
        invited_by_staff_account_id = EXCLUDED.invited_by_staff_account_id,
        verification_token = EXCLUDED.verification_token,
        token_expires_at = EXCLUDED.token_expires_at,
        claimed_at = NULL,
        created_at = now()
      RETURNING id, first_name, last_name, email, role, created_at
      `,
      [
        user.facility_id,
        normalizedFirstName,
        normalizedLastName,
        normalizedEmail,
        normalizedRole,
        user.sub,
        verificationToken,
      ],
    );

    await client.query("COMMIT");

    const emailResult = await sendCaregiverInviteEmail({
      caregiverEmail: normalizedEmail,
      caregiverName: displayName,
      facilityName,
      verificationToken,
      temporaryPassword,
    });

    return res.status(201).json({
      ok: true,
      caregiver: {
        ...inviteResult.rows[0],
        full_name: displayName,
        status: "INVITED",
      },
      email_sent: emailResult.sent,
      ...(emailResult.sent || process.env.NODE_ENV === "production"
        ? {}
        : {
            invite_preview: {
              verification_token: verificationToken,
              temporary_password: temporaryPassword,
            },
          }),
    });
  } catch (err) {
    await client.query("ROLLBACK").catch(() => null);
    console.error("Create caregiver invitation error:", err);
    return res.status(500).json({ error: "Failed to add caregiver invitation" });
  } finally {
    client.release();
  }
});

export default router;
