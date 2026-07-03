import crypto from "crypto";
import { pool } from "../db";
import { sendSms } from "../utils/sms";

export function sha256(value: string) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

export function issueManageToken() {
  const rawToken = crypto.randomBytes(24).toString("hex");
  const tokenHash = sha256(rawToken);
  return { rawToken, tokenHash };
}

export function issueManageLinkUrl(rawToken: string) {
  const appBaseUrl = process.env.APP_BASE_URL ?? "http://localhost:3000";
  return `${appBaseUrl}/appointment-manage/${encodeURIComponent(rawToken)}`;
}

export function isSameCalendarDay(a: Date, b: Date) {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

export function normalizeRoom(room?: string | null) {
  const trimmed = String(room ?? "").trim();
  if (!trimmed) return null;
  // Persist just the number/name so UI/API can consistently render "Room X".
  return trimmed.replace(/^room\s+/i, "").trim() || null;
}

// Shared status projection so list rows and aggregate counts stay in sync.
export const APPOINTMENT_STATUS_SQL = `
  CASE
    WHEN a.status IN ('COMPLETED', 'CANCELLED') THEN a.status
    WHEN now() >= a.end_at THEN 'COMPLETED'
    WHEN now() >= a.start_at THEN 'IN_PROGRESS'
    WHEN now() >= (
      CASE
        WHEN a.transportation_required = true AND a.transportation_pickup_at IS NOT NULL
          THEN a.transportation_pickup_at
        ELSE a.start_at
      END
    ) - make_interval(mins => a.reminder_minutes_before) THEN 'COMING_SOON'
    ELSE 'UPCOMING'
  END
`;

export async function dispatchDueReminders(facilityId: string) {
  const dueResult = await pool.query(
    `
    SELECT
      a.id,
      a.patient_id,
      a.start_at,
      a.end_at,
      a.transportation_required,
      a.transportation_pickup_at,
      a.reminder_minutes_before,
      p.full_name AS patient_name
    FROM appointments a
    JOIN patients p ON p.id = a.patient_id
    WHERE a.facility_id = $1
      AND a.status NOT IN ('COMPLETED', 'CANCELLED')
      AND a.reminder_sent_at IS NULL
      AND now() >= (
        CASE
          WHEN a.transportation_required = true AND a.transportation_pickup_at IS NOT NULL
            THEN a.transportation_pickup_at
          ELSE a.start_at
        END
      ) - make_interval(mins => a.reminder_minutes_before)
    ORDER BY a.start_at ASC
    `,
    [facilityId],
  );

  for (const appt of dueResult.rows as Array<{
    id: string;
    patient_id: string;
    start_at: string;
    end_at: string;
    transportation_required: boolean;
    transportation_pickup_at: string | null;
    reminder_minutes_before: number;
    patient_name: string;
  }>) {
    const caregiverResult = await pool.query(
      `
      SELECT sa.phone_e164
      FROM patient_assignments pa
      JOIN staff_accounts sa ON sa.id = pa.staff_account_id
      WHERE pa.facility_id = $1
        AND pa.patient_id = $2
        AND sa.role IN ('NURSE', 'CAREGIVER')
        AND sa.sms_opt_in = true
        AND sa.phone_e164 IS NOT NULL
      `,
      [facilityId, appt.patient_id],
    );

    const reminderReference =
      appt.transportation_required && appt.transportation_pickup_at
        ? `Transport pickup is at ${new Date(appt.transportation_pickup_at).toLocaleString()}.`
        : `Appointment is from ${new Date(appt.start_at).toLocaleString()} to ${new Date(appt.end_at).toLocaleString()}.`;
    const msg = ["BeeSafe reminder:", `${appt.patient_name}.`, reminderReference].join(
      " ",
    );

    const smsResults = await Promise.all(
      caregiverResult.rows.map((row: { phone_e164: string }) =>
        sendSms({ to: row.phone_e164, body: msg }),
      ),
    );

    const sentCount = smsResults.filter((r) => r.sent).length;
    if (caregiverResult.rows.length === 0 || sentCount > 0) {
      await pool.query(
        `
        UPDATE appointments
        SET reminder_sent_at = now()
        WHERE id = $1
        `,
        [appt.id],
      );
    } else {
      console.error("[sms] Reminder send failed; keeping reminder unsent for retry", {
        appointment_id: appt.id,
        patient_id: appt.patient_id,
        error: smsResults[0]?.error ?? "Unknown SMS error",
      });
    }
  }
}

export async function notifyAssignedCaregivers(params: {
  facilityId: string;
  patientId: string;
  appointmentId?: string;
  title: string;
  body: string;
}) {
  try {
    const caregiverResult = await pool.query(
      `
      SELECT sa.id, sa.phone_e164, sa.sms_opt_in
      FROM patient_assignments pa
      JOIN staff_accounts sa ON sa.id = pa.staff_account_id
      WHERE pa.facility_id = $1
        AND pa.patient_id = $2
        AND sa.role IN ('NURSE', 'CAREGIVER')
      `,
      [params.facilityId, params.patientId],
    );

    const caregiverIds = caregiverResult.rows.map((row: { id: string }) => row.id);
    if (caregiverIds.length > 0) {
      await pool.query(
        `
        INSERT INTO notifications (
          facility_id,
          staff_account_id,
          title,
          body,
          related_type,
          related_id
        )
        SELECT
          $1,
          id,
          $2,
          $3,
          'APPOINTMENT',
          $4
        FROM unnest($5::uuid[]) AS id
        `,
        [
          params.facilityId,
          params.title,
          params.body,
          params.appointmentId ?? null,
          caregiverIds,
        ],
      );
    }

    const smsRecipients = caregiverResult.rows.filter(
      (row: { phone_e164: string | null; sms_opt_in: boolean }) =>
        row.sms_opt_in && Boolean(row.phone_e164),
    );
    await Promise.all(
      smsRecipients.map((row: { phone_e164: string }) =>
        sendSms({ to: row.phone_e164, body: params.body }),
      ),
    );
  } catch (err) {
    console.error("Failed to send caregiver notifications:", err);
  }
}
