import { Router } from "express";
import { pool } from "../db";
import { requireAuth } from "../middleware/requireAuth";

const router = Router();

router.get("/", requireAuth, async (req: any, res) => {
  const user = req.user as {
    sub: string;
    role: "ADMIN" | "NURSE" | "CAREGIVER";
    facility_id: string;
  };

  try {
    const limit = Math.min(
      parseInt(String(req.query.limit ?? "5"), 10) || 5,
      50,
    );
    const offset = parseInt(String(req.query.offset ?? "0"), 10) || 0;
    const search = String(req.query.search ?? "").trim();

    if (user.role === "ADMIN") {
      const countParams: any[] = [user.facility_id];
      let searchClause = "";

      if (search) {
        countParams.push(`%${search}%`);
        searchClause = `AND full_name ILIKE $2`;
      }

      const countResult = await pool.query(
        `
        SELECT COUNT(*)::int AS total
        FROM patients
        WHERE facility_id = $1
        ${searchClause}
        `,
        countParams,
      );

      const dataParams: any[] = [...countParams, limit, offset];
      const limitParam = dataParams.length - 1;
      const offsetParam = dataParams.length;

      const result = await pool.query(
        `
        SELECT
          p.id,
          p.full_name,
          p.date_of_birth,
          p.accessibility_needs,
          p.medications,
          p.allergies,
          p.health_conditions,
          p.health_history,
          p.contact_info,
          p.created_at,
          COALESCE(
            (
              SELECT array_agg(pa.staff_account_id::text ORDER BY pa.created_at ASC)
              FROM patient_assignments pa
              WHERE pa.facility_id = p.facility_id
                AND pa.patient_id = p.id
            ),
            ARRAY[]::text[]
          ) AS caregiver_ids
        FROM patients p
        WHERE p.facility_id = $1
        ${searchClause}
        ORDER BY p.created_at DESC
        LIMIT $${limitParam} OFFSET $${offsetParam}
        `,
        dataParams,
      );

      return res.json({
        ok: true,
        patients: result.rows,
        total: countResult.rows[0].total,
        limit,
        offset,
      });
    }

    const countParams: any[] = [user.facility_id, user.sub];
    let searchClause = "";

    if (search) {
      countParams.push(`%${search}%`);
      searchClause = `AND p.full_name ILIKE $3`;
    }

    const countResult = await pool.query(
      `
      SELECT COUNT(*)::int AS total
      FROM patient_assignments pa
      JOIN patients p ON p.id = pa.patient_id
      WHERE pa.facility_id = $1
        AND pa.staff_account_id = $2
      ${searchClause}
      `,
      countParams,
    );

    const dataParams: any[] = [...countParams, limit, offset];
    const limitParam = dataParams.length - 1;
    const offsetParam = dataParams.length;

    const result = await pool.query(
      `
      SELECT
        p.id,
        p.full_name,
        p.date_of_birth,
        p.accessibility_needs,
        p.medications,
        p.allergies,
        p.health_conditions,
        p.health_history,
        p.contact_info,
        p.created_at,
        COALESCE(
          (
            SELECT array_agg(pa2.staff_account_id::text ORDER BY pa2.created_at ASC)
            FROM patient_assignments pa2
            WHERE pa2.facility_id = pa.facility_id
              AND pa2.patient_id = pa.patient_id
          ),
          ARRAY[]::text[]
        ) AS caregiver_ids
      FROM patient_assignments pa
      JOIN patients p ON p.id = pa.patient_id
      WHERE pa.facility_id = $1
        AND pa.staff_account_id = $2
      ${searchClause}
      ORDER BY p.created_at DESC
      LIMIT $${limitParam} OFFSET $${offsetParam}
      `,
      dataParams,
    );

    return res.json({
      ok: true,
      patients: result.rows,
      total: countResult.rows[0].total,
      limit,
      offset,
    });
  } catch (err) {
    console.error("List patients error:", err);
    return res.status(500).json({ error: "Failed to load patients" });
  }
});

router.post("/", requireAuth, async (req: any, res) => {
  const user = req.user as {
    sub: string;
    role: "ADMIN" | "NURSE" | "CAREGIVER";
    facility_id: string;
  };

  if (user.role !== "ADMIN") {
    return res.status(403).json({ error: "Only admins can create patients" });
  }

  const {
    full_name,
    date_of_birth,
    accessibility_needs,
    medications,
    allergies,
    health_conditions,
    health_history,
    contact_info,
    caregiver_ids,
  } = req.body || {};

  if (!full_name || typeof full_name !== "string") {
    return res.status(400).json({ error: "full_name is required" });
  }

  if (!Array.isArray(caregiver_ids) || caregiver_ids.length === 0) {
    return res
      .status(400)
      .json({ error: "At least one caregiver must be assigned" });
  }

  const normalizedCaregiverIds = Array.from(
    new Set(
      caregiver_ids
        .filter((id: unknown): id is string => typeof id === "string")
        .map((id) => id.trim())
        .filter(Boolean),
    ),
  );

  if (normalizedCaregiverIds.length === 0) {
    return res
      .status(400)
      .json({ error: "At least one caregiver must be assigned" });
  }

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const result = await client.query(
      `
      INSERT INTO patients (
        facility_id,
        full_name,
        date_of_birth,
        accessibility_needs,
        medications,
        allergies,
        health_conditions,
        health_history,
        contact_info
      )
      VALUES ($1,$2,$3,COALESCE($4,'{}'::jsonb),$5,$6,$7,$8,$9)
      RETURNING *
      `,
      [
        user.facility_id,
        full_name.trim(),
        date_of_birth ?? null,
        accessibility_needs ?? null,
        medications ?? null,
        allergies ?? null,
        health_conditions ?? null,
        health_history ?? null,
        contact_info ?? null,
      ],
    );

    const patient = result.rows[0] as { id: string };

    const caregiverResult = await client.query(
      `
      SELECT id
      FROM staff_accounts
      WHERE facility_id = $1
        AND role IN ('NURSE', 'CAREGIVER')
        AND id = ANY($2::uuid[])
      `,
      [user.facility_id, normalizedCaregiverIds],
    );

    if (caregiverResult.rows.length !== normalizedCaregiverIds.length) {
      await client.query("ROLLBACK");
      return res
        .status(400)
        .json({ error: "One or more selected caregivers are invalid" });
    }

    await client.query(
      `
      INSERT INTO patient_assignments (facility_id, patient_id, staff_account_id)
      SELECT $1, $2, sa.id
      FROM staff_accounts sa
      WHERE sa.facility_id = $1
        AND sa.id = ANY($3::uuid[])
      ON CONFLICT (patient_id, staff_account_id) DO NOTHING
      `,
      [user.facility_id, patient.id, normalizedCaregiverIds],
    );

    await client.query("COMMIT");
    return res.status(201).json({ ok: true, patient: result.rows[0] });
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("Create patient error:", err);
    return res.status(500).json({ error: "Failed to create patient" });
  } finally {
    client.release();
  }
});

router.patch("/:id", requireAuth, async (req: any, res) => {
  const user = req.user as {
    sub: string;
    role: "ADMIN" | "NURSE" | "CAREGIVER";
    facility_id: string;
  };

  const { id } = req.params;

  const {
    full_name,
    date_of_birth,
    accessibility_needs,
    medications,
    allergies,
    health_conditions,
    health_history,
    contact_info,
    caregiver_ids,
  } = req.body || {};

  if (!full_name || typeof full_name !== "string") {
    return res.status(400).json({ error: "full_name is required" });
  }

  try {
    if (user.role === "ADMIN") {
      const normalizedCaregiverIds = Array.from(
        new Set(
          Array.isArray(caregiver_ids)
            ? caregiver_ids
                .filter((caregiverId: unknown): caregiverId is string => typeof caregiverId === "string")
                .map((caregiverId) => caregiverId.trim())
                .filter(Boolean)
            : [],
        ),
      );

      if (Array.isArray(caregiver_ids) && normalizedCaregiverIds.length === 0) {
        return res
          .status(400)
          .json({ error: "Transfer ownership requires one valid caregiver" });
      }

      if (normalizedCaregiverIds.length > 1) {
        return res
          .status(400)
          .json({ error: "Transfer ownership supports one caregiver at a time" });
      }

      const client = await pool.connect();

      try {
        await client.query("BEGIN");

        const result = await client.query(
          `
          UPDATE patients
          SET
            full_name = $1,
            date_of_birth = $2,
            accessibility_needs = COALESCE($3, '{}'::jsonb),
            medications = $4,
            allergies = $5,
            health_conditions = $6,
            health_history = $7,
            contact_info = $8
          WHERE id = $9
            AND facility_id = $10
          RETURNING *
          `,
          [
            full_name.trim(),
            date_of_birth ?? null,
            accessibility_needs ?? null,
            medications ?? null,
            allergies ?? null,
            health_conditions ?? null,
            health_history ?? null,
            contact_info ?? null,
            id,
            user.facility_id,
          ],
        );

        if (result.rowCount === 0) {
          await client.query("ROLLBACK");
          return res.status(404).json({ error: "Patient not found" });
        }

        if (normalizedCaregiverIds.length === 1) {
          const caregiverExists = await client.query(
            `
            SELECT id
            FROM staff_accounts
            WHERE facility_id = $1
              AND role IN ('NURSE', 'CAREGIVER')
              AND id = $2
            LIMIT 1
            `,
            [user.facility_id, normalizedCaregiverIds[0]],
          );

          if (caregiverExists.rowCount === 0) {
            await client.query("ROLLBACK");
            return res
              .status(400)
              .json({ error: "Selected caregiver is invalid" });
          }

          await client.query(
            `
            DELETE FROM patient_assignments
            WHERE facility_id = $1
              AND patient_id = $2
            `,
            [user.facility_id, id],
          );

          await client.query(
            `
            INSERT INTO patient_assignments (facility_id, patient_id, staff_account_id)
            VALUES ($1, $2, $3)
            ON CONFLICT (patient_id, staff_account_id) DO NOTHING
            `,
            [user.facility_id, id, normalizedCaregiverIds[0]],
          );
        }

        const assignmentResult = await client.query<{ staff_account_id: string }>(
          `
          SELECT staff_account_id
          FROM patient_assignments
          WHERE facility_id = $1
            AND patient_id = $2
          ORDER BY created_at ASC
          `,
          [user.facility_id, id],
        );

        await client.query("COMMIT");

        return res.json({
          ok: true,
          patient: {
            ...result.rows[0],
            caregiver_ids: assignmentResult.rows.map((row) => row.staff_account_id),
          },
        });
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      } finally {
        client.release();
      }
    }

    const assignmentCheck = await pool.query(
      `
      SELECT 1
      FROM patient_assignments
      WHERE facility_id = $1
        AND patient_id = $2
        AND staff_account_id = $3
      LIMIT 1
      `,
      [user.facility_id, id, user.sub],
    );

    if (assignmentCheck.rowCount === 0) {
      return res
        .status(403)
        .json({ error: "You are not assigned to this patient" });
    }

    const result = await pool.query(
      `
      UPDATE patients
      SET
        full_name = $1,
        date_of_birth = $2,
        accessibility_needs = COALESCE($3, '{}'::jsonb),
        medications = $4,
        allergies = $5,
        health_conditions = $6,
        health_history = $7,
        contact_info = $8
      WHERE id = $9
        AND facility_id = $10
      RETURNING *
      `,
      [
        full_name.trim(),
        date_of_birth ?? null,
        accessibility_needs ?? null,
        medications ?? null,
        allergies ?? null,
        health_conditions ?? null,
        health_history ?? null,
        contact_info ?? null,
        id,
        user.facility_id,
      ],
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ error: "Patient not found" });
    }
    const assignmentResult = await pool.query<{ staff_account_id: string }>(
      `
      SELECT staff_account_id
      FROM patient_assignments
      WHERE facility_id = $1
        AND patient_id = $2
      ORDER BY created_at ASC
      `,
      [user.facility_id, id],
    );

    return res.json({
      ok: true,
      patient: {
        ...result.rows[0],
        caregiver_ids: assignmentResult.rows.map((row) => row.staff_account_id),
      },
    });
  } catch (err) {
    console.error("Update patient error:", err);
    return res.status(500).json({ error: "Failed to update patient" });
  }
});

router.delete("/:id", requireAuth, async (req: any, res) => {
  try {
    const user = req.user as {
      sub: string;
      role: "ADMIN" | "NURSE" | "CAREGIVER";
      facility_id: string;
    };

    if (user.role !== "ADMIN") {
      return res.status(403).json({ error: "Only admins can delete patients" });
    }

    const facilityId = user.facility_id;
    const { id } = req.params;

    const result = await pool.query(
      `
      DELETE FROM patients
      WHERE id = $1 AND facility_id = $2
      `,
      [id, facilityId],
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ ok: false, error: "Patient not found" });
    }

    return res.json({ ok: true });
  } catch (err: any) {
    console.error("Delete patient error:", err);
    return res.status(500).json({ ok: false, error: err.message });
  }
});

export default router;
