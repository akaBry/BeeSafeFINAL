/**
 * Sends the password reset link email using the same SMTP config as caregiver invites.
 * Expects: SMTP_HOST, SMTP_PORT, SMTP_FROM, and optionally SMTP_USER, SMTP_PASS.
 */

export async function sendPasswordResetEmail(
  to: string,
  resetUrl: string,
): Promise<{ sent: boolean; reason?: string }> {
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM } =
    process.env;

  const text = [
    "You requested a password reset for your BeeSafe account.",
    "",
    "Click the link below to choose a new password (link expires in 1 hour):",
    resetUrl,
    "",
    "If you didn't request this, you can safely ignore this email.",
  ].join("\n");

  if (!SMTP_HOST || !SMTP_PORT || !SMTP_FROM) {
    console.warn(
      "[password-reset-email] SMTP config missing; email not sent. Preview:",
      { to, resetUrl },
    );
    return { sent: false, reason: "SMTP not configured" };
  }

  try {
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
      to,
      subject: "BeeSafe – Reset your password",
      text,
    });

    return { sent: true };
  } catch (err) {
    console.error("[password-reset-email] Failed to send", err);
    return { sent: false, reason: "send failed" };
  }
}
