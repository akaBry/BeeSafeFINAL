import { Router } from "express";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import { pool } from "../db";
import { validatePassword } from "../lib/passwordPolicy";
import { requireAuth } from "../middleware/requireAuth";
import { normalizePhoneForSms, sendSms } from "../utils/sms";
import { sendPasswordResetEmail } from "../utils/passwordResetEmail";
import { sendAdminVerificationEmail } from "../utils/adminVerificationEmail";

const router = Router();

router.post("/check-facility", async (req, res) => {
  const { licenseId } = req.body as { licenseId?: string };
  const normalizedLicenseId = licenseId?.trim();

  if (!normalizedLicenseId) {
    return res.status(400).json({ error: "License ID is required" });
  }

  try {
    const existing = await pool.query(
      "SELECT id FROM facilities WHERE license_id = $1 LIMIT 1",
      [normalizedLicenseId],
    );

    return res.json({
      ok: true,
      available: existing.rows.length === 0,
    });
  } catch (err) {
    console.error("Check facility error:", err);
    return res
      .status(500)
      .json({ error: "Failed to check facility availability" });
  }
});

router.post("/register", async (req, res) => {
  const { facilityName, licenseId, firstName, lastName, email, password } =
    req.body as {
      facilityName: string;
      licenseId: string;
      firstName: string;
      lastName: string;
      email: string;
      password: string;
    };

  if (
    !facilityName ||
    !licenseId ||
    !firstName ||
    !lastName ||
    !email ||
    !password
  ) {
    return res.status(400).json({ error: "All fields are required" });
  }

  const policy = validatePassword(password);
  if (!policy.ok) {
    return res.status(400).json({
      error: "Password does not meet requirements.",
      requirements: policy.reasons,
    });
  }

  try {
    const normalizedEmail = email.trim().toLowerCase();

    const existing = await pool.query(
      "SELECT id FROM staff_accounts WHERE lower(email) = lower($1) LIMIT 1",
      [normalizedEmail],
    );
    if (existing.rows.length > 0) {
      return res.status(409).json({ error: "Email already registered" });
    }

    const salt = await bcrypt.genSalt(12);
    const passwordHash = await bcrypt.hash(password, salt);

    const facilityResult = await pool.query(
      `
      INSERT INTO facilities (facility_name, license_id)
      VALUES ($1, $2)
      RETURNING id
      `,
      [facilityName, licenseId],
    );

    const facilityId = facilityResult.rows[0].id as string;

    const userResult = await pool.query(
      `
      INSERT INTO staff_accounts (
        facility_id,
        first_name,
        last_name,
        email,
        role,
        password_hash,
        password_salt,
        must_change_password
      )
      VALUES ($1, $2, $3, $4, 'ADMIN', $5, $6, false)
      RETURNING id, role, facility_id, email, first_name, last_name
      `,
      [
        facilityId,
        firstName.trim(),
        lastName.trim(),
        normalizedEmail,
        passwordHash,
        salt,
      ],
    );

    const user = userResult.rows[0] as {
      id: string;
      role: "ADMIN" | "NURSE" | "CAREGIVER";
      facility_id: string;
      email: string;
      first_name: string;
      last_name: string;
    };

    // Sign a short-lived token used only for admin email verification.
    const verificationToken = jwt.sign(
      {
        sub: user.id,
        email: user.email,
        purpose: "admin_email_verify",
      },
      process.env.JWT_ACCESS_SECRET!,
      { expiresIn: "24h" },
    );
    const appBaseUrl = process.env.APP_BASE_URL ?? "http://localhost:3000";
    // Frontend page that will call back to /verify-admin-email.
    const verificationUrl = `${appBaseUrl}/verify-email?token=${encodeURIComponent(verificationToken)}`;
    const emailResult = await sendAdminVerificationEmail({
      email: user.email,
      fullName: `${user.first_name} ${user.last_name}`.trim(),
      verificationUrl,
    });

    return res.status(201).json({
      ok: true,
      verification_email_sent: emailResult.sent,
      user: {
        id: user.id,
        role: user.role,
        firstName: user.first_name,
        lastName: user.last_name,
        email: user.email,
      },
    });
  } catch (err) {
    const pgErr = err as { code?: string; constraint?: string };
    if (
      pgErr.code === "23505" &&
      pgErr.constraint?.includes("facilities_license_id")
    ) {
      return res.status(409).json({ error: "Facility already registered" });
    }
    console.error("Register error:", err);
    return res.status(500).json({ error: "Failed to register account" });
  }
});

router.post("/register-caregiver", async (_req, res) => {
  return res.status(410).json({
    error:
      "Self-registration is disabled. Ask your admin for an invite email and verify using the link.",
  });
});

router.post("/verify-caregiver-invite", async (req, res) => {
  const { token } = req.body as { token?: string };
  if (!token?.trim()) {
    return res.status(400).json({ error: "Verification token is required" });
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const inviteResult = await client.query(
      `
      SELECT id, facility_id, email, claimed_at, token_expires_at
      FROM caregiver_invites
      WHERE verification_token = $1
      LIMIT 1
      FOR UPDATE
      `,
      [token.trim()],
    );

    const invite = inviteResult.rows[0] as
      | {
          id: string;
          facility_id: string;
          email: string;
          claimed_at: string | null;
          token_expires_at: string;
        }
      | undefined;

    if (!invite) {
      await client.query("ROLLBACK");
      return res.status(400).json({ error: "Invalid verification link" });
    }

    if (invite.claimed_at) {
      await client.query("COMMIT");
      return res.json({ ok: true, already_verified: true });
    }

    if (new Date(invite.token_expires_at).getTime() < Date.now()) {
      await client.query("ROLLBACK");
      return res.status(400).json({ error: "Verification link has expired" });
    }

    await client.query(
      `
      UPDATE staff_accounts
      SET email_verified_at = now()
      WHERE facility_id = $1
        AND lower(email) = lower($2)
        AND role IN ('NURSE', 'CAREGIVER')
      `,
      [invite.facility_id, invite.email],
    );

    await client.query(
      "UPDATE caregiver_invites SET claimed_at = now() WHERE id = $1",
      [invite.id],
    );

    await client.query("COMMIT");
    return res.json({ ok: true });
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("Verify caregiver invite error:", err);
    return res.status(500).json({ error: "Failed to verify invite" });
  } finally {
    client.release();
  }
});

router.post("/login", async (req, res) => {
  const { email, password } = req.body as { email: string; password: string };
  if (!email || !password) {
    return res.status(400).json({ error: "Email/Password is required" });
  }
  const normalizedEmail = email.trim().toLowerCase();

  const r = await pool.query(
    `
    SELECT
      id,
      facility_id,
      email,
      role,
      password_hash,
      email_verified_at,
      must_change_password
    FROM staff_accounts
    WHERE lower(email) = lower($1)
    LIMIT 1
    `,
    [normalizedEmail],
  );
  const user = r.rows[0] as
    | {
        id: string;
        facility_id: string;
        email: string;
        role: "ADMIN" | "NURSE" | "CAREGIVER";
        password_hash: string;
        email_verified_at: string | null;
        must_change_password: boolean;
      }
    | undefined;

  if (!user) return res.status(401).json({ error: "Invalid credentials" });

  if (!user.email_verified_at) {
    return res.status(403).json({
      error: "Please verify your email before signing in",
    });
  }

  const ok = await bcrypt.compare(password, user.password_hash);
  if (!ok) return res.status(401).json({ error: "Invalid credentials" });

  const token = jwt.sign(
    {
      sub: user.id,
      role: user.role,
      facility_id: user.facility_id,
      email: user.email,
    },
    process.env.JWT_ACCESS_SECRET!,
    { expiresIn: "30m" },
  );

  res.cookie("access_token", token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 30 * 60 * 1000,
  });

  return res.json({ ok: true, requires_password_change: user.must_change_password });
});

router.post("/verify-admin-email", async (req, res) => {
  const { token } = req.body as { token?: string };
  if (!token?.trim()) {
    return res.status(400).json({ error: "Verification token is required" });
  }

  try {
    const payload = jwt.verify(token.trim(), process.env.JWT_ACCESS_SECRET!) as {
      sub?: string;
      email?: string;
      purpose?: string;
    };
    if (
      payload.purpose !== "admin_email_verify" ||
      !payload.sub ||
      !payload.email
    ) {
      return res.status(400).json({ error: "Invalid verification token" });
    }

    // If the account is already verified, keep it as-is.
    const result = await pool.query(
      `
      UPDATE staff_accounts
      SET email_verified_at = COALESCE(email_verified_at, now())
      WHERE id = $1
        AND lower(email) = lower($2)
        AND role = 'ADMIN'
      RETURNING id, email_verified_at
      `,
      [payload.sub, payload.email],
    );

    if (!result.rows[0]) {
      return res.status(404).json({ error: "Verification record not found" });
    }

    return res.json({ ok: true });
  } catch {
    return res.status(400).json({ error: "Invalid or expired verification link" });
  }
});

router.post("/change-password", requireAuth, async (req: any, res) => {
  const authUser = req.user as { sub?: string };
  const { currentPassword, newPassword } = req.body as {
    currentPassword: string;
    newPassword: string;
  };

  if (!authUser?.sub) return res.status(401).json({ error: "Unauthenticated" });
  if (!currentPassword || !newPassword) {
    return res
      .status(400)
      .json({ error: "Current password and new password are required" });
  }

  const policy = validatePassword(newPassword);
  if (!policy.ok) {
    return res.status(400).json({
      error: "Password does not meet requirements.",
      requirements: policy.reasons,
    });
  }

  const userResult = await pool.query(
    "SELECT password_hash FROM staff_accounts WHERE id = $1 LIMIT 1",
    [authUser.sub],
  );
  const user = userResult.rows[0] as { password_hash: string } | undefined;
  if (!user) return res.status(404).json({ error: "User not found" });

  const validCurrent = await bcrypt.compare(currentPassword, user.password_hash);
  if (!validCurrent) {
    return res.status(401).json({ error: "Current password is incorrect" });
  }

  const salt = await bcrypt.genSalt(12);
  const passwordHash = await bcrypt.hash(newPassword, salt);

  await pool.query(
    `
    UPDATE staff_accounts
    SET password_hash = $1,
        password_salt = $2,
        must_change_password = false
    WHERE id = $3
    `,
    [passwordHash, salt, authUser.sub],
  );

  return res.json({ ok: true });
});

router.patch("/sms-preferences", requireAuth, async (req: any, res) => {
  const authUser = req.user as { sub?: string; role?: string };
  const { phoneNumber, smsOptIn } = req.body as {
    phoneNumber?: string;
    smsOptIn?: boolean;
  };

  if (!authUser?.sub) return res.status(401).json({ error: "Unauthenticated" });
  if (typeof smsOptIn !== "boolean") {
    return res.status(400).json({ error: "smsOptIn must be true or false" });
  }

  const normalizedPhone = phoneNumber ? normalizePhoneForSms(phoneNumber) : null;
  if (smsOptIn && !normalizedPhone) {
    return res.status(400).json({
      error: "A valid phone number is required to enable SMS notifications.",
    });
  }

  const updateResult = await pool.query(
    `
    UPDATE staff_accounts
    SET phone_e164 = $1,
        sms_opt_in = $2
    WHERE id = $3
    RETURNING id, role, phone_e164, sms_opt_in
    `,
    [normalizedPhone, smsOptIn, authUser.sub],
  );

  const updated = updateResult.rows[0] as
    | {
        id: string;
        role: "ADMIN" | "NURSE" | "CAREGIVER";
        phone_e164: string | null;
        sms_opt_in: boolean;
      }
    | undefined;

  if (!updated) return res.status(404).json({ error: "User not found" });

  let confirmationSent = false;
  let confirmationError: string | null = null;

  if (updated.sms_opt_in && updated.phone_e164) {
    const smsResult = await sendSms({
      to: updated.phone_e164,
      body: "BeeSafe: SMS reminders are now enabled for your account.",
    });

    if (smsResult.sent) {
      confirmationSent = true;
      await pool.query(
        `
        UPDATE staff_accounts
        SET sms_confirmed_at = now()
        WHERE id = $1
        `,
        [updated.id],
      );
    } else {
      confirmationError = smsResult.error ?? "Could not send confirmation SMS.";
    }
  }

  return res.json({
    ok: true,
    sms_opt_in: updated.sms_opt_in,
    phone_e164: updated.phone_e164,
    confirmation_sms_sent: confirmationSent,
    confirmation_sms_error: confirmationError,
  });
});

router.post("/reset-password", async (req, res) => {
  const { token, newPassword } = req.body as { token?: string; newPassword?: string };

  if (!token?.trim() || !newPassword) {
    return res
      .status(400)
      .json({ error: "Reset token and new password are required" });
  }

  const policy = validatePassword(newPassword);
  if (!policy.ok) {
    return res.status(400).json({
      error: "Password does not meet requirements.",
      requirements: policy.reasons,
    });
  }

  try {
    const payload = jwt.verify(
      token.trim(),
      process.env.JWT_RESET_SECRET || process.env.JWT_ACCESS_SECRET!,
    ) as { sub?: string };

    if (!payload?.sub) {
      return res.status(400).json({ error: "Invalid reset link" });
    }

    const salt = await bcrypt.genSalt(12);
    const passwordHash = await bcrypt.hash(newPassword, salt);

    await pool.query(
      `
      UPDATE staff_accounts
      SET password_hash = $1,
          password_salt = $2,
          must_change_password = false
      WHERE id = $3
      `,
      [passwordHash, salt, payload.sub],
    );

    return res.json({ ok: true });
  } catch {
    return res.status(400).json({ error: "Reset link is invalid or expired" });
  }
});

router.post("/forgot-password", async (req, res) => {
  const { email } = req.body as { email?: string };

  if (!email) {
    return res.status(400).json({ error: "Email is required" });
  }

  const normalizedEmail = email.trim().toLowerCase();

  try {
    const r = await pool.query(
      "SELECT id, email FROM staff_accounts WHERE lower(email) = lower($1) LIMIT 1",
      [normalizedEmail],
    );
    const user = r.rows[0] as { id: string; email: string } | undefined;

    if (!user) {
      return res.json({ ok: true });
    }

    const resetToken = jwt.sign(
      { sub: user.id, email: user.email },
      process.env.JWT_RESET_SECRET || process.env.JWT_ACCESS_SECRET!,
      { expiresIn: "1h" },
    );

    const frontendBase = process.env.FRONTEND_BASE_URL || "http://localhost:3000";
    const resetUrl = `${frontendBase}/change-password?token=${resetToken}`;

    const emailResult = await sendPasswordResetEmail(user.email, resetUrl);
    if (!emailResult.sent) {
      console.warn(
        "[forgot-password] Reset email not sent:",
        emailResult.reason,
        "– Link (dev):",
        resetUrl,
      );
    }

    return res.json({ ok: true });
  } catch (err) {
    console.error("Forgot password error:", err);
    return res.status(500).json({ error: "Failed to start password reset" });
  }
});

router.post("/logout", (_req, res) => {
  res.clearCookie("access_token");
  res.json({ ok: true });
});

export default router;
