export type SmsSendResult = {
  sent: boolean;
  provider: "email_gateway" | "none";
  error?: string;
};

function normalizeUsPhoneToE164(input: string): string | null {
  const digits = input.replace(/\D/g, "");

  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
  if (input.startsWith("+") && digits.length >= 8 && digits.length <= 15) {
    return `+${digits}`;
  }

  return null;
}

export function normalizePhoneForSms(input: string): string | null {
  return normalizeUsPhoneToE164(input.trim());
}

function toUsTenDigitNumber(e164: string): string | null {
  const digits = e164.replace(/\D/g, "");
  if (digits.length === 10) return digits;
  if (digits.length === 11 && digits.startsWith("1")) return digits.slice(1);
  return null;
}

export async function sendSms({
  to,
  body,
}: {
  to: string;
  body: string;
}): Promise<SmsSendResult> {
  const {
    SMTP_HOST,
    SMTP_PORT,
    SMTP_USER,
    SMTP_PASS,
    SMTP_FROM,
    SMS_FALLBACK_DOMAIN,
  } = process.env;

  if (!SMTP_HOST || !SMTP_PORT || !SMTP_FROM || !SMS_FALLBACK_DOMAIN) {
    return {
      sent: false,
      provider: "none",
      error:
        "SMS email gateway not configured. Set SMTP_* and SMS_FALLBACK_DOMAIN.",
    };
  }

  const local = toUsTenDigitNumber(to);
  if (!local) {
    return {
      sent: false,
      provider: "email_gateway",
      error: "SMS gateway currently supports US numbers only.",
    };
  }

  const gatewayAddress = `${local}@${SMS_FALLBACK_DOMAIN}`;

  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const nodemailer = require("nodemailer");
    const transporter = nodemailer.createTransport({
      host: SMTP_HOST,
      port: Number(SMTP_PORT),
      secure: Number(SMTP_PORT) === 465,
      auth:
        SMTP_USER && SMTP_PASS ? { user: SMTP_USER, pass: SMTP_PASS } : undefined,
    });

    await transporter.sendMail({
      from: SMTP_FROM,
      to: gatewayAddress,
      subject: "",
      text: body,
    });

    return { sent: true, provider: "email_gateway" };
  } catch (err) {
    return {
      sent: false,
      provider: "email_gateway",
      error:
        err instanceof Error ? err.message : "Failed to send SMS via email gateway.",
    };
  }
}
