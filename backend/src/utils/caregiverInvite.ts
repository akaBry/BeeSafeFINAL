import crypto from "crypto";

type InviteEmailPayload = {
  caregiverEmail: string;
  caregiverName: string;
  facilityName?: string | null;
  verificationToken: string;
  temporaryPassword: string;
};

export function generateTemporaryPassword(length = 12): string {
  const alphabet =
    "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%";
  while (true) {
    const bytes = crypto.randomBytes(length);
    let value = "";
    for (let i = 0; i < length; i += 1) {
      value += alphabet[bytes[i] % alphabet.length];
    }
    if (
      /[A-Z]/.test(value) &&
      /[a-z]/.test(value) &&
      /\d/.test(value) &&
      /[^A-Za-z0-9]/.test(value)
    ) {
      return value;
    }
  }
}

export function generateVerificationToken(): string {
  return crypto.randomBytes(24).toString("hex");
}

export async function sendCaregiverInviteEmail(
  payload: InviteEmailPayload,
): Promise<{ sent: boolean; reason?: string }> {
  const {
    SMTP_HOST,
    SMTP_PORT,
    SMTP_USER,
    SMTP_PASS,
    SMTP_FROM,
    APP_BASE_URL,
  } = process.env;

  const verifyUrl = `${APP_BASE_URL ?? "http://localhost:3000"}/register-caregiver?token=${encodeURIComponent(payload.verificationToken)}`;
  const facilityLine = payload.facilityName
    ? `Facility: ${payload.facilityName}\n`
    : "";
  const text = [
    `Hello ${payload.caregiverName},`,
    "",
    "You were invited to BeeSafe as a caregiver.",
    facilityLine.trim(),
    `Temporary password: ${payload.temporaryPassword}`,
    "",
    "Verify your account using this link:",
    verifyUrl,
    "",
    "After verification, sign in and you will be prompted to change your password.",
  ]
    .filter(Boolean)
    .join("\n");

  if (!SMTP_HOST || !SMTP_PORT || !SMTP_FROM) {
    console.warn(
      "[invite-email] SMTP config missing; email not sent. Preview:",
      {
        to: payload.caregiverEmail,
        subject: "BeeSafe caregiver account verification",
        verifyUrl,
        temporaryPassword: payload.temporaryPassword,
      },
    );
    return { sent: false, reason: "SMTP not configured" };
  }

  try {
    // optional dependency at runtime; fallback logs when unavailable
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const nodemailer = require("nodemailer");
    const transporter = nodemailer.createTransport({
      host: SMTP_HOST,
      port: Number(SMTP_PORT),
      secure: Number(SMTP_PORT) === 465,
      auth:
        SMTP_USER && SMTP_PASS
          ? { user: SMTP_USER, pass: SMTP_PASS }
          : undefined,
    });

    await transporter.sendMail({
      from: SMTP_FROM,
      to: payload.caregiverEmail,
      subject: "BeeSafe caregiver account verification",
      text,
    });

    return { sent: true };
  } catch (err) {
    console.error("[invite-email] Failed to send caregiver invite email", err);
    return { sent: false, reason: "send failed" };
  }
}
