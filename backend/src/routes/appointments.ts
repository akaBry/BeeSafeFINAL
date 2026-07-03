import { Router } from "express";
import { pool } from "../db";
import { requireAuth } from "../middleware/requireAuth";
import {
  sendAppointmentCompletedEmail,
  sendAppointmentCancelledEmail,
  sendAppointmentManageEmail,
} from "../utils/appointmentManageEmail";
import {
  APPOINTMENT_STATUS_SQL,
  dispatchDueReminders,
  isSameCalendarDay,
  issueManageLinkUrl,
  issueManageToken,
  normalizeRoom,
  notifyAssignedCaregivers,
  sha256,
} from "./appointments.helpers";

const router = Router();

router.get("/appointments", requireAuth, async (req: any, res) => {
  try {
    const user = req.user as
      | {
          sub?: string;
          role?: "ADMIN" | "NURSE" | "CAREGIVER";
          facility_id?: string;
        }
      | undefined;
    const facilityId = user?.facility_id;
    if (!facilityId) {
      return res.status(401).json({ ok: false, error: "Unauthenticated" });
    }

    await dispatchDueReminders(facilityId);

    const limit = Math.min(parseInt(String(req.query.limit ?? "50"), 10) || 50, 100);
    const offset = parseInt(String(req.query.offset ?? "0"), 10) || 0;
    const search = String(req.query.search ?? "").trim();

    const baseParams: Array<string | number> = [facilityId];
    let assignmentClause = "";
    if (user?.role !== "ADMIN") {
      if (!user?.sub) {
        return res.status(401).json({ ok: false, error: "Unauthenticated" });
      }
      baseParams.push(user.sub);
      assignmentClause = `AND EXISTS (
        SELECT 1
        FROM patient_assignments pa
        WHERE pa.facility_id = a.facility_id
          AND pa.patient_id = a.patient_id
          AND pa.staff_account_id = $${baseParams.length}
      )`;
    }

    let searchClause = "";

    if (search) {
      baseParams.push(`%${search}%`);
      const searchParam = `$${baseParams.length}`;
      searchClause = `
        AND (
          p.full_name ILIKE ${searchParam}
          OR COALESCE(a.room, '') ILIKE ${searchParam}
          OR COALESCE(a.reason, '') ILIKE ${searchParam}
          OR COALESCE(a.external_address, '') ILIKE ${searchParam}
        )
      `;
    }

    // Fetch totals with the same filters used by the paginated list.
    const countResult = await pool.query(
      `
      SELECT
        COUNT(*)::int AS total,
        COUNT(*) FILTER (
          WHERE (${APPOINTMENT_STATUS_SQL}) IN ('UPCOMING', 'COMING_SOON')
        )::int AS upcoming_total
      FROM appointments a
      JOIN patients p ON p.id = a.patient_id
      WHERE a.facility_id = $1
      ${assignmentClause}
      ${searchClause}
      `,
      baseParams,
    );

    const listParams = [...baseParams, limit, offset];
    const limitParam = `$${listParams.length - 1}`;
    const offsetParam = `$${listParams.length}`;

    const { rows } = await pool.query(
      `
      SELECT
        a.id,
        a.patient_id,
        p.full_name AS patient_name,
        a.contact_email,
        a.location_type,
        a.external_address,
        a.room,
        a.reason,
        a.transportation_required,
        a.transportation_notes,
        a.contact_post_visit_notes,
        a.contact_post_visit_notes_submitted_at,
        a.transportation_pickup_at,
        a.scheduled_at,
        a.start_at,
        a.end_at,
        a.reminder_minutes_before,
        ${APPOINTMENT_STATUS_SQL} AS status
      FROM appointments a
      JOIN patients p ON p.id = a.patient_id
      WHERE a.facility_id = $1
      ${assignmentClause}
      ${searchClause}
      ORDER BY a.start_at ASC
      LIMIT ${limitParam} OFFSET ${offsetParam}
      `,
      listParams,
    );

    const totals = countResult.rows[0] as { total?: number; upcoming_total?: number } | undefined;
    return res.json({
      ok: true,
      appointments: rows,
      limit,
      offset,
      total: totals?.total ?? 0,
      upcoming_total: totals?.upcoming_total ?? 0,
    });
  } catch (err: any) {
    console.error("List appointments error", err);
    return res.status(500).json({ ok: false, error: err.message ?? "Server error" });
  }
});

router.get("/appointments/:id", requireAuth, async (req: any, res) => {
  try {
    const user = req.user as
      | {
          sub?: string;
          role?: "ADMIN" | "NURSE" | "CAREGIVER";
          facility_id?: string;
        }
      | undefined;

    if (!user?.facility_id) {
      return res.status(401).json({ ok: false, error: "Unauthenticated" });
    }

    const appointmentId = String(req.params.id ?? "").trim();
    if (!appointmentId) {
      return res.status(400).json({ ok: false, error: "Appointment ID is required" });
    }

    const params: Array<string> = [user.facility_id, appointmentId];
    let assignmentClause = "";
    if (user?.role !== "ADMIN") {
      if (!user?.sub) {
        return res.status(401).json({ ok: false, error: "Unauthenticated" });
      }
      params.push(user.sub);
      assignmentClause = `AND EXISTS (
        SELECT 1
        FROM patient_assignments pa
        WHERE pa.facility_id = a.facility_id
          AND pa.patient_id = a.patient_id
          AND pa.staff_account_id = $3
      )`;
    }

    const result = await pool.query(
      `
      SELECT
        a.id,
        a.patient_id,
        p.full_name AS patient_name,
        a.contact_email,
        a.location_type,
        a.external_address,
        a.room,
        a.reason,
        a.transportation_required,
        a.transportation_notes,
        a.contact_post_visit_notes,
        a.contact_post_visit_notes_submitted_at,
        a.transportation_pickup_at,
        a.scheduled_at,
        a.start_at,
        a.end_at,
        a.reminder_minutes_before,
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
        END AS status
      FROM appointments a
      JOIN patients p ON p.id = a.patient_id
      WHERE a.facility_id = $1
        AND a.id = $2
      ${assignmentClause}
      LIMIT 1
      `,
      params,
    );

    if (!result.rows[0]) {
      return res.status(404).json({ ok: false, error: "Appointment not found" });
    }

    return res.json({ ok: true, appointment: result.rows[0] });
  } catch (err: any) {
    return res.status(500).json({ ok: false, error: err.message ?? "Server error" });
  }
});

router.get("/appointments/manage/:token", async (req, res) => {
  try {
    const rawToken = String(req.params.token ?? "").trim();
    if (!rawToken) {
      return res.status(400).json({ ok: false, error: "Token is required" });
    }

    const tokenHash = sha256(rawToken);

    const { rows } = await pool.query(
      `
      SELECT
        a.id,
        p.full_name AS patient_name,
        a.contact_email,
        a.location_type,
        a.external_address,
        a.room,
        a.reason,
        a.transportation_required,
        a.transportation_notes,
        a.contact_post_visit_notes,
        a.contact_post_visit_notes_submitted_at,
        a.transportation_pickup_at,
        a.start_at,
        a.end_at,
        a.reminder_minutes_before,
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
        END AS status
      FROM appointments a
      JOIN patients p ON p.id = a.patient_id
      WHERE a.manage_token_hash = $1
        AND a.manage_token_expires_at > now()
      LIMIT 1
      `,
      [tokenHash],
    );

    const appointment = rows[0];
    if (!appointment) {
      return res.status(404).json({ ok: false, error: "Invalid or expired link" });
    }

    return res.json({ ok: true, appointment });
  } catch (err: any) {
    return res.status(500).json({ ok: false, error: err.message ?? "Server error" });
  }
});

router.patch("/appointments/manage/:token", async (req, res) => {
  try {
    const rawToken = String(req.params.token ?? "").trim();
    if (!rawToken) {
      return res.status(400).json({ ok: false, error: "Token is required" });
    }

    const tokenHash = sha256(rawToken);

    const lookup = await pool.query(
      `
      SELECT
        a.id,
        a.facility_id,
        a.patient_id,
        a.start_at,
        a.end_at,
        a.status,
        a.transportation_required,
        a.transportation_pickup_at,
        p.full_name AS patient_name
      FROM appointments a
      JOIN patients p ON p.id = a.patient_id
      WHERE manage_token_hash = $1
        AND manage_token_expires_at > now()
      LIMIT 1
      `,
      [tokenHash],
    );

    const existing = lookup.rows[0] as
      | {
          id: string;
          facility_id: string;
          patient_id: string;
          start_at: string;
          end_at: string;
          status: string;
          transportation_required: boolean;
          transportation_pickup_at: string | null;
          patient_name: string;
        }
      | undefined;
    if (!existing) {
      return res.status(404).json({ ok: false, error: "Invalid or expired link" });
    }

    const {
      action,
      message,
      post_visit_notes,
      start_at,
      end_at,
      room,
      reason,
      transportation_required,
      transportation_notes,
      transportation_pickup_at,
    } = req.body as {
      action?: "cancel" | "update" | "message" | "post_visit_notes";
      message?: string;
      post_visit_notes?: string;
      start_at?: string;
      end_at?: string;
      room?: string | null;
      reason?: string | null;
      transportation_required?: boolean;
      transportation_notes?: string | null;
      transportation_pickup_at?: string | null;
    };

    if (action === "message") {
      const msg = String(message ?? "").trim();
      if (!msg) {
        return res
          .status(400)
          .json({ ok: false, error: "Message is required" });
      }

      await notifyAssignedCaregivers({
        facilityId: existing.facility_id,
        patientId: existing.patient_id,
        appointmentId: existing.id,
        title: "Appointment contact message",
        body: `BeeSafe message from appointment contact for ${existing.patient_name}: ${msg}`,
      });

      return res.json({ ok: true });
    }

    if (action === "cancel") {
      const cancelled = await pool.query(
        `
        UPDATE appointments
        SET status = 'CANCELLED'
        WHERE id = $1
        RETURNING id
        `,
        [existing.id],
      );

      await notifyAssignedCaregivers({
        facilityId: existing.facility_id,
        patientId: existing.patient_id,
        appointmentId: existing.id,
        title: "Appointment cancelled",
        body: `BeeSafe update: ${existing.patient_name}'s appointment was cancelled by the external contact.`,
      });

      return res.json({ ok: true, appointment: cancelled.rows[0] });
    }

    if (action === "post_visit_notes") {
      const notes = String(post_visit_notes ?? "").trim();
      if (!notes) {
        return res
          .status(400)
          .json({ ok: false, error: "Post-visit notes are required" });
      }

      // Contacts can only submit final notes after the visit is done.
      const hasEnded = new Date() >= new Date(existing.end_at);
      if (!hasEnded && existing.status !== "COMPLETED") {
        return res.status(400).json({
          ok: false,
          error: "Post-visit notes can only be submitted after the appointment ends",
        });
      }

      const updatedNotes = await pool.query(
        `
        UPDATE appointments
        SET
          contact_post_visit_notes = $2,
          contact_post_visit_notes_submitted_at = now()
        WHERE id = $1
        RETURNING
          id,
          contact_post_visit_notes,
          contact_post_visit_notes_submitted_at
        `,
        [existing.id, notes],
      );

      await notifyAssignedCaregivers({
        facilityId: existing.facility_id,
        patientId: existing.patient_id,
        appointmentId: existing.id,
        // Let assigned caregivers know that new follow-up details are ready.
        title: "Post-visit notes added",
        body: `BeeSafe update: ${existing.patient_name}'s contact added post-visit notes.`,
      });

      return res.json({ ok: true, appointment: updatedNotes.rows[0] });
    }

    const nextStartAt = start_at ? new Date(start_at) : new Date(existing.start_at);
    const nextEndAt = end_at ? new Date(end_at) : new Date(existing.end_at);
    const nextTransportationRequired =
      typeof transportation_required === "boolean"
        ? transportation_required
        : existing.transportation_required;
    const nextPickupAtRaw =
      typeof transportation_pickup_at === "string"
        ? transportation_pickup_at
        : existing.transportation_pickup_at;
    const nextPickupAt = nextPickupAtRaw ? new Date(nextPickupAtRaw) : null;
    if (Number.isNaN(nextStartAt.getTime()) || Number.isNaN(nextEndAt.getTime())) {
      return res.status(400).json({ ok: false, error: "Invalid start_at or end_at" });
    }
    if (nextEndAt <= nextStartAt) {
      return res.status(400).json({ ok: false, error: "end_at must be after start_at" });
    }
    if (!isSameCalendarDay(nextStartAt, nextEndAt)) {
      return res.status(400).json({
        ok: false,
        error: "start_at and end_at must be on the same day",
      });
    }
    if (nextPickupAt && Number.isNaN(nextPickupAt.getTime())) {
      return res
        .status(400)
        .json({ ok: false, error: "Invalid transportation_pickup_at" });
    }
    if (nextTransportationRequired && !nextPickupAt) {
      return res.status(400).json({
        ok: false,
        error: "transportation_pickup_at is required when transportation is needed",
      });
    }
    if (nextPickupAt && nextPickupAt > nextStartAt) {
      return res.status(400).json({
        ok: false,
        error: "transportation_pickup_at must be before or at start_at",
      });
    }

    const updated = await pool.query(
      `
      UPDATE appointments
      SET
        start_at = $2,
        end_at = $3,
        scheduled_at = $2,
        room = COALESCE($4, room),
        reason = COALESCE($5, reason),
        transportation_required = COALESCE($6, transportation_required),
        transportation_notes = COALESCE($7, transportation_notes),
        transportation_pickup_at = CASE
          WHEN $6::boolean = false THEN NULL
          WHEN $8::timestamptz IS NOT NULL THEN $8::timestamptz
          ELSE transportation_pickup_at
        END,
        status = 'UPCOMING',
        reminder_sent_at = NULL
      WHERE id = $1
      RETURNING id
      `,
      [
        existing.id,
        nextStartAt.toISOString(),
        nextEndAt.toISOString(),
        normalizeRoom(room),
        reason ?? null,
        typeof transportation_required === "boolean"
          ? transportation_required
          : null,
        transportation_notes ?? null,
        nextPickupAt ? nextPickupAt.toISOString() : null,
      ],
    );

    await notifyAssignedCaregivers({
      facilityId: existing.facility_id,
      patientId: existing.patient_id,
      appointmentId: existing.id,
      title: "Appointment updated",
      body: `BeeSafe update: ${existing.patient_name}'s appointment was updated by the external contact. New time: ${nextStartAt.toLocaleString()} - ${nextEndAt.toLocaleString()}.`,
    });

    return res.json({ ok: true, appointment: updated.rows[0] });
  } catch (err: any) {
    return res.status(500).json({ ok: false, error: err.message ?? "Server error" });
  }
});

router.post("/appointments", requireAuth, async (req: any, res) => {
  try {
    const user = req.user;
    const facilityId = user.facility_id;

    const {
      patient_id,
      patient_name,
      location_type,
      external_address,
      room,
      reason,
      transportation_required,
      transportation_notes,
      transportation_pickup_at,
      contact_email,
      start_at,
      end_at,
      scheduled_at,
      reminder_minutes_before,
    } = req.body as {
      patient_id?: string;
      patient_name?: string;
      location_type?: "INTERNAL" | "EXTERNAL" | string;
      external_address?: string;
      room?: string;
      reason?: string;
      transportation_required?: boolean;
      transportation_notes?: string;
      transportation_pickup_at?: string;
      contact_email?: string;
      start_at?: string;
      end_at?: string;
      scheduled_at?: string;
      reminder_minutes_before?: number;
    };

    // We accept either start_at or scheduled_at for backwards compatibility.
    const startAtRaw = start_at ?? scheduled_at;
    if (!startAtRaw || !end_at) {
      return res.status(400).json({ ok: false, error: "start_at and end_at are required" });
    }
    const reasonValue = reason?.trim();
    if (!reasonValue) {
      return res.status(400).json({ ok: false, error: "reason is required" });
    }
    const roomValue = normalizeRoom(room);
    const locationType =
      String(location_type ?? "INTERNAL").trim().toUpperCase() === "EXTERNAL"
        ? "EXTERNAL"
        : "INTERNAL";
    const externalAddressValue = external_address?.trim() || null;
    if (locationType === "INTERNAL" && !roomValue) {
      return res.status(400).json({ ok: false, error: "room is required for internal appointments" });
    }
    if (locationType === "EXTERNAL" && !externalAddressValue) {
      return res.status(400).json({ ok: false, error: "external_address is required for external appointments" });
    }

    const startAt = new Date(startAtRaw);
    const endAt = new Date(end_at);
    if (Number.isNaN(startAt.getTime()) || Number.isNaN(endAt.getTime())) {
      return res.status(400).json({ ok: false, error: "Invalid start_at or end_at" });
    }
    if (endAt <= startAt) {
      return res.status(400).json({ ok: false, error: "end_at must be after start_at" });
    }
    if (!isSameCalendarDay(startAt, endAt)) {
      return res
        .status(400)
        .json({ ok: false, error: "start_at and end_at must be on the same day" });
    }
    const transportationRequired =
      locationType === "EXTERNAL" ? true : Boolean(transportation_required);
    const transportationNotesValue =
      locationType === "EXTERNAL"
        ? transportation_notes?.trim() || null
        : null;
    const pickupAt = transportation_pickup_at ? new Date(transportation_pickup_at) : null;
    if (pickupAt && Number.isNaN(pickupAt.getTime())) {
      return res.status(400).json({ ok: false, error: "Invalid transportation_pickup_at" });
    }
    if (transportationRequired && !pickupAt) {
      return res.status(400).json({
        ok: false,
        error: "transportation_pickup_at is required when transportation is needed",
      });
    }
    if (pickupAt && pickupAt > startAt) {
      return res.status(400).json({
        ok: false,
        error: "transportation_pickup_at must be before or at start_at",
      });
    }
    if (locationType === "EXTERNAL") {
      if (!transportationNotesValue) {
        return res.status(400).json({
          ok: false,
          error: "transportation_notes are required for external appointments",
        });
      }
      if (!pickupAt) {
        return res.status(400).json({
          ok: false,
          error: "transportation_pickup_at is required for external appointments",
        });
      }
    }

    let patientId = patient_id?.trim();

    if (!patientId && patient_name?.trim()) {
      const patientLookup = await pool.query(
        `
        SELECT id
        FROM patients
        WHERE facility_id = $1
          AND lower(full_name) = lower($2)
        LIMIT 1
        `,
        [facilityId, patient_name.trim()],
      );
      patientId = patientLookup.rows[0]?.id;
    }

    if (!patientId) {
      return res
        .status(400)
        .json({ ok: false, error: "patient_id or valid patient_name is required" });
    }

    const reminderMinutes = Number.isFinite(reminder_minutes_before)
      ? Math.max(0, Number(reminder_minutes_before))
      : 10;
    const contactEmail = contact_email?.trim().toLowerCase() || null;
    if (!contactEmail) {
      return res.status(400).json({ ok: false, error: "contact_email is required" });
    }
    const tokenPair = issueManageToken();
    const manageToken = tokenPair.rawToken;
    const manageTokenHash = tokenPair.tokenHash;

    const insertResult = await pool.query(
      `
      INSERT INTO appointments (
        facility_id,
        patient_id,
        contact_email,
        manage_token_hash,
        manage_token_expires_at,
        manage_link_sent_at,
        location_type,
        external_address,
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
      VALUES ($1, $2, $3, $4, now() + interval '14 days', NULL, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, 'UPCOMING')
      RETURNING id, patient_id, contact_email, location_type, external_address, room, reason, transportation_required, transportation_notes, transportation_pickup_at, scheduled_at, start_at, end_at, reminder_minutes_before, status
      `,
      [
        facilityId,
        patientId,
        contactEmail,
        manageTokenHash,
        locationType,
        locationType === "EXTERNAL" ? externalAddressValue : null,
        locationType === "INTERNAL" ? roomValue : null,
        reasonValue,
        transportationRequired,
        transportationNotesValue,
        pickupAt ? pickupAt.toISOString() : null,
        startAt.toISOString(),
        startAt.toISOString(),
        endAt.toISOString(),
        reminderMinutes,
      ],
    );

    const appointment = insertResult.rows[0];

    const patientResult = await pool.query(
      `
      SELECT full_name
      FROM patients
      WHERE id = $1
      LIMIT 1
      `,
      [patientId],
    );
    const patientName = patientResult.rows[0]?.full_name ?? "Patient";
    let manageLinkEmailSent = false;

    const manageUrl = issueManageLinkUrl(manageToken);
    const emailResult = await sendAppointmentManageEmail({
      contactEmail,
      patientName,
      startAtIso: startAt.toISOString(),
      endAtIso: endAt.toISOString(),
      locationType,
      room: locationType === "INTERNAL" ? roomValue : null,
      externalAddress: locationType === "EXTERNAL" ? externalAddressValue : null,
      reason: reasonValue,
      transportationRequired,
      transportationPickupAtIso: pickupAt ? pickupAt.toISOString() : null,
      transportationNotes: transportationNotesValue,
      manageUrl,
    });
    manageLinkEmailSent = emailResult.sent;

    if (emailResult.sent) {
      await pool.query(
        `
        UPDATE appointments
        SET manage_link_sent_at = now()
        WHERE id = $1
        `,
        [appointment.id],
      );
    }

    return res.status(201).json({
      ok: true,
      manage_link_email_sent: manageLinkEmailSent,
      appointment: {
        ...appointment,
        patient_name: patientName,
      },
    });
  } catch (err: any) {
    console.error("Create appointment error", err);
    return res.status(500).json({ ok: false, error: err.message ?? "Server error" });
  }
});

router.delete("/appointments/:id", requireAuth, async (req: any, res) => {
  try {
    const user = req.user;
    const facilityId = user.facility_id;
    const { id } = req.params;

    const result = await pool.query(
      `
      UPDATE appointments
      SET status = 'CANCELLED'
      WHERE id = $1 AND facility_id = $2
      RETURNING id
      `,
      [id, facilityId],
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ ok: false, error: "Appointment not found" });
    }

    return res.json({
      ok: true,
      contact_email_notified: false,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Server error";
    return res.status(500).json({ ok: false, error: message });
  }
});

router.patch("/appointments/:id/complete", requireAuth, async (req: any, res) => {
  try {
    const user = req.user;
    const facilityId = user.facility_id;
    const id = req.params.id;

    const { rows } = await pool.query(
      `
      UPDATE appointments
      SET status = 'COMPLETED'
      WHERE id = $1 AND facility_id = $2
      RETURNING
      id,
      patient_id,
      manage_token_hash,
      manage_token_expires_at,
      room,
      reason,
      contact_email,
      transportation_required,
      transportation_notes,
      start_at,
      end_at,
      reminder_minutes_before,
      status
      `,
      [id, facilityId],
    );

    if (!rows[0]) {
      return res.status(404).json({ ok: false, error: "Appointment not found" });
    }

    const appointment = rows[0] as {
      id: string;
      patient_id: string;
      manage_token_hash: string | null;
      manage_token_expires_at: string | null;
      contact_email: string | null;
    };

    const patientResult = await pool.query(
      `
      SELECT full_name
      FROM patients
      WHERE id = $1
      LIMIT 1
      `,
      [appointment.patient_id],
    );
    const patientName = patientResult.rows[0]?.full_name ?? "Patient";

    if (appointment.contact_email) {
      const nextToken = issueManageToken();
      const postNotesUrl = `${issueManageLinkUrl(nextToken.rawToken)}?mode=post-notes`;

      await pool.query(
        `
        UPDATE appointments
        SET
          manage_token_hash = $2,
          manage_token_expires_at = now() + interval '14 days',
          manage_link_sent_at = now()
        WHERE id = $1
        `,
        [appointment.id, nextToken.tokenHash],
      );

      await sendAppointmentCompletedEmail({
        contactEmail: appointment.contact_email,
        patientName,
        manageUrl: postNotesUrl,
      });
    }

    return res.json({ ok: true, appointment: rows[0] });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Server error";
    return res.status(500).json({ ok: false, error: message });
  }
});

export default router;
