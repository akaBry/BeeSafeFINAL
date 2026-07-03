import { Router } from "express";
import { pool } from "../db";
import { requireAuth } from "../middleware/requireAuth";

const router = Router();

router.get("/notifications", requireAuth, async (req: any, res) => {
  try {
    const user = req.user as
      | { sub?: string; facility_id?: string }
      | undefined;
    const staffId = user?.sub;
    const facilityId = user?.facility_id;
    if (!staffId || !facilityId) {
      return res.status(401).json({ ok: false, error: "Unauthenticated" });
    }

    const limit = Math.min(parseInt(String(req.query.limit ?? "20"), 10) || 20, 50);
    const offset = parseInt(String(req.query.offset ?? "0"), 10) || 0;

    const [listResult, unreadResult, totalResult] = await Promise.all([
      pool.query(
        `
        SELECT id, title, body, related_type, related_id, read_at, created_at
        FROM notifications
        WHERE facility_id = $1
          AND staff_account_id = $2
        -- Stable tie-break for deterministic paging when timestamps match.
        ORDER BY created_at DESC, id DESC
        LIMIT $3 OFFSET $4
        `,
        [facilityId, staffId, limit, offset],
      ),
      pool.query(
        `
        SELECT COUNT(*)::int AS count
        FROM notifications
        WHERE facility_id = $1
          AND staff_account_id = $2
          AND read_at IS NULL
        `,
        [facilityId, staffId],
      ),
      pool.query(
        `
        SELECT COUNT(*)::int AS count
        FROM notifications
        WHERE facility_id = $1
          AND staff_account_id = $2
        `,
        [facilityId, staffId],
      ),
    ]);

    return res.json({
      ok: true,
      notifications: listResult.rows,
      unread_count: unreadResult.rows[0]?.count ?? 0,
      total_count: totalResult.rows[0]?.count ?? 0,
      limit,
      offset,
    });
  } catch (err: any) {
    return res.status(500).json({ ok: false, error: err.message ?? "Server error" });
  }
});

router.patch("/notifications/:id/read", requireAuth, async (req: any, res) => {
  try {
    const user = req.user as
      | { sub?: string; facility_id?: string }
      | undefined;
    const staffId = user?.sub;
    const facilityId = user?.facility_id;
    if (!staffId || !facilityId) {
      return res.status(401).json({ ok: false, error: "Unauthenticated" });
    }

    const { id } = req.params;
    const result = await pool.query(
      `
      UPDATE notifications
      SET read_at = COALESCE(read_at, now())
      WHERE id = $1
        AND facility_id = $2
        AND staff_account_id = $3
      RETURNING id, read_at
      `,
      [id, facilityId, staffId],
    );

    if (!result.rows[0]) {
      return res.status(404).json({ ok: false, error: "Notification not found" });
    }

    return res.json({ ok: true, notification: result.rows[0] });
  } catch (err: any) {
    return res.status(500).json({ ok: false, error: err.message ?? "Server error" });
  }
});

router.patch("/notifications/read-all", requireAuth, async (req: any, res) => {
  try {
    const user = req.user as
      | { sub?: string; facility_id?: string }
      | undefined;
    const staffId = user?.sub;
    const facilityId = user?.facility_id;
    if (!staffId || !facilityId) {
      return res.status(401).json({ ok: false, error: "Unauthenticated" });
    }

    const result = await pool.query(
      `
      UPDATE notifications
      SET read_at = now()
      WHERE facility_id = $1
        AND staff_account_id = $2
        AND read_at IS NULL
      RETURNING id
      `,
      [facilityId, staffId],
    );

    return res.json({ ok: true, updated: result.rowCount ?? 0 });
  } catch (err: any) {
    return res.status(500).json({ ok: false, error: err.message ?? "Server error" });
  }
});

export default router;
