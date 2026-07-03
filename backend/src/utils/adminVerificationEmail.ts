type AdminVerificationEmailPayload = {
  email: string;
  fullName: string;
  verificationUrl: string;
};

export async function sendAdminVerificationEmail(
  payload: AdminVerificationEmailPayload,
): Promise<{ sent: boolean; reason?: string }> {
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM } =
    process.env;

  const text = [
    `Hi ${payload.fullName},`,
    "",
    "Please verify your BeeSafe administrator account by opening this link:",
    payload.verificationUrl,
    "",
    "If you did not create this account, you can ignore this email.",
  ].join("\n");

  if (!SMTP_HOST || !SMTP_PORT || !SMTP_FROM) {
    // Keep signup working even if email is not fully configured yet.
    console.warn(
      "[admin-verify-email] SMTP config missing; email not sent. Preview:",
      {
        to: payload.email,
        verificationUrl: payload.verificationUrl,
      },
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
      to: payload.email,
      subject: "Verify your BeeSafe administrator account",
      text,
    });

    return { sent: true };
  } catch (err) {
    console.error("[admin-verify-email] Failed to send", err);
    return { sent: false, reason: "send failed" };
  }
}
