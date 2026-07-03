type AppointmentManageEmailPayload = {
  contactEmail: string;
  patientName: string;
  startAtIso: string;
  endAtIso: string;
  locationType: "INTERNAL" | "EXTERNAL";
  room?: string | null;
  externalAddress?: string | null;
  reason?: string | null;
  transportationRequired?: boolean;
  transportationPickupAtIso?: string | null;
  transportationNotes?: string | null;
  manageUrl: string;
};

export async function sendAppointmentManageEmail(
  payload: AppointmentManageEmailPayload,
): Promise<{ sent: boolean; reason?: string }> {
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM } =
    process.env;

  const text = [
    "A beesafe appointment has been requested.",
    "",
    `Patient: ${payload.patientName}`,
    `Start: ${new Date(payload.startAtIso).toLocaleString()}`,
    `End: ${new Date(payload.endAtIso).toLocaleString()}`,
    `Reason: ${payload.reason?.trim() ? payload.reason : "Not provided"}`,
    `Location Type: ${payload.locationType === "EXTERNAL" ? "External" : "Internal"}`,
    payload.locationType === "EXTERNAL"
      ? `Address: ${payload.externalAddress?.trim() ? payload.externalAddress : "Not provided"}`
      : `Room: ${payload.room?.trim() ? payload.room : "Not provided"}`,
    `Transportation Required: ${payload.transportationRequired ? "Yes" : "No"}`,
    payload.transportationRequired
      ? `Transportation Pickup: ${
          payload.transportationPickupAtIso
            ? new Date(payload.transportationPickupAtIso).toLocaleString()
            : "Not provided"
        }`
      : null,
    payload.transportationRequired
      ? `Transportation Notes: ${
          payload.transportationNotes?.trim()
            ? payload.transportationNotes
            : "Not provided"
        }`
      : null,
    "",
    "Use the link to modify, deny, or accept the appointment:",
    payload.manageUrl,
  ]
    .filter(Boolean)
    .join("\n");

  if (!SMTP_HOST || !SMTP_PORT || !SMTP_FROM) {
    console.warn(
      "[appointment-email] SMTP config missing; email not sent. Preview:",
      {
        to: payload.contactEmail,
        manageUrl: payload.manageUrl,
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
      to: payload.contactEmail,
      subject: "BeeSafe appointment requested",
      text,
    });

    return { sent: true };
  } catch (err) {
    console.error("[appointment-email] Failed to send", err);
    return { sent: false, reason: "send failed" };
  }
}

type AppointmentCancelledEmailPayload = {
  contactEmail: string;
  patientName: string;
  manageUrl: string;
};

type AppointmentCompletedEmailPayload = {
  contactEmail: string;
  patientName: string;
  manageUrl: string;
};

export async function sendAppointmentCancelledEmail(
  payload: AppointmentCancelledEmailPayload,
): Promise<{ sent: boolean; reason?: string }> {
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM } =
    process.env;

  const text = [
    `The BeeSafe appointment for ${payload.patientName} was cancelled.`,
    "",
    "You can use this link to request a new appointment time or message the caregiver team:",
    payload.manageUrl,
  ].join("\n");

  if (!SMTP_HOST || !SMTP_PORT || !SMTP_FROM) {
    console.warn(
      "[appointment-cancel-email] SMTP config missing; email not sent. Preview:",
      {
        to: payload.contactEmail,
        manageUrl: payload.manageUrl,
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
      to: payload.contactEmail,
      subject: "BeeSafe appointment cancelled",
      text,
    });

    return { sent: true };
  } catch (err) {
    console.error("[appointment-cancel-email] Failed to send", err);
    return { sent: false, reason: "send failed" };
  }
}

export async function sendAppointmentCompletedEmail(
  payload: AppointmentCompletedEmailPayload,
): Promise<{ sent: boolean; reason?: string }> {
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM } =
    process.env;

  const text = [
    `The BeeSafe appointment for ${payload.patientName} has ended.`,
    "",
    "Please use this link to submit post-appointment notes:",
    payload.manageUrl,
  ].join("\n");

  if (!SMTP_HOST || !SMTP_PORT || !SMTP_FROM) {
    console.warn(
      "[appointment-complete-email] SMTP config missing; email not sent. Preview:",
      {
        to: payload.contactEmail,
        manageUrl: payload.manageUrl,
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
      to: payload.contactEmail,
      subject: "BeeSafe appointment completed",
      text,
    });

    return { sent: true };
  } catch (err) {
    console.error("[appointment-complete-email] Failed to send", err);
    return { sent: false, reason: "send failed" };
  }
}
