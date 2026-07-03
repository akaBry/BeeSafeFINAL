import { Router } from "express";
import { pool } from "../db";
import { requireAuth } from "../middleware/requireAuth";

const router = Router();

const APPOINTMENT_STATUS_SQL = `
CASE
  WHEN status IN ('COMPLETED', 'CANCELLED') THEN status
  WHEN now() >= end_at THEN 'COMPLETED'
  WHEN now() >= start_at THEN 'IN_PROGRESS'
  WHEN now() >= (
    CASE
      WHEN transportation_required = true AND transportation_pickup_at IS NOT NULL
        THEN transportation_pickup_at
      ELSE start_at
    END
  ) - make_interval(mins => reminder_minutes_before) THEN 'COMING_SOON'
  ELSE 'UPCOMING'
END
`;

type RangeConfig = {
  // SQL condition applied against a column (e.g. a.start_at) to restrict rows to the range.
  // Empty string means "no restriction" (all time).
  whereSql: (column: string) => string;
  // Granularity used when bucketing the appointment trend chart.
  bucket: "day" | "month";
  // Format string used in TO_CHAR for chart x-axis labels.
  labelFormat: string;
  // How many buckets to display. null means "all available".
  bucketCount: number | null;
};

const RANGE_CONFIGS: Record<string, RangeConfig> = {
  "7d": {
    whereSql: (c) => `${c} >= NOW() - INTERVAL '7 days'`,
    bucket: "day",
    labelFormat: "Dy",
    bucketCount: 7,
  },
  "14d": {
    whereSql: (c) => `${c} >= NOW() - INTERVAL '14 days'`,
    bucket: "day",
    labelFormat: "Mon DD",
    bucketCount: 14,
  },
  "30d": {
    whereSql: (c) => `${c} >= NOW() - INTERVAL '30 days'`,
    bucket: "day",
    labelFormat: "Mon DD",
    bucketCount: 30,
  },
  "1y": {
    whereSql: (c) => `${c} >= NOW() - INTERVAL '1 year'`,
    bucket: "month",
    labelFormat: "Mon YYYY",
    bucketCount: 12,
  },
  all: {
    whereSql: () => "",
    bucket: "month",
    labelFormat: "Mon YYYY",
    bucketCount: null,
  },
};

// Unknown range keys fall back to "30d" so a bad query param never breaks the page.
function getRangeConfig(range: string): RangeConfig {
  return RANGE_CONFIGS[range] ?? RANGE_CONFIGS["30d"];
}

// Builds an `AND ...` clause (including the leading "AND") for a column, or an
// empty string when the selected range covers all time.
function andRangeClause(range: RangeConfig, column: string): string {
  const sql = range.whereSql(column);
  return sql ? `AND ${sql}` : "";
}

router.get("/summary", requireAuth, async (req: any, res) => {
  try {
    const user = req.user as {
      facility_id: string;
      role: "ADMIN" | "NURSE" | "CAREGIVER";
    };

    // Restrict reports access to admins only
    if (user.role !== "ADMIN") {
      return res.status(403).json({ ok: false, error: "Admin access required" });
    }

    const facilityId = user.facility_id;

    // Shared time range filter that controls the stat cards, trend chart,
    // and the recently cancelled appointments list.
    const rangeKey = String(req.query.range ?? "30d").trim();
    const range = getRangeConfig(rangeKey);

    const cancelledSearch = String(req.query.cancelled_search ?? "").trim();
    // Clamp page and limit so a malformed request can't produce a negative
    // offset or pull back an unbounded result set.
    const cancelledPage = Math.max(
      parseInt(String(req.query.cancelled_page ?? "1"), 10) || 1,
      1,
    );
    const cancelledLimit = Math.min(
      Math.max(parseInt(String(req.query.cancelled_limit ?? "5"), 10) || 5, 1),
      20,
    );
    const cancelledOffset = (cancelledPage - 1) * cancelledLimit;

    const cancelledRangeClause = andRangeClause(range, "a.start_at");
    const appointmentsRangeClause = andRangeClause(range, "start_at");
    const patientsRangeClause = andRangeClause(range, "created_at");
    const staffRangeClause = andRangeClause(range, "created_at");

    const cancelledParams: Array<string | number> = [facilityId];
    let cancelledSearchClause = "";

    if (cancelledSearch) {
      cancelledParams.push(`%${cancelledSearch}%`);
      const searchParam = `$${cancelledParams.length}`;
      cancelledSearchClause = `
        AND (
          p.full_name ILIKE ${searchParam}
          OR (sa.first_name || ' ' || sa.last_name) ILIKE ${searchParam}
        )
      `;
    }

    cancelledParams.push(cancelledLimit, cancelledOffset);
    const cancelledLimitParam = `$${cancelledParams.length - 1}`;
    const cancelledOffsetParam = `$${cancelledParams.length}`;

    // The count query reuses the same filters but not LIMIT/OFFSET, so slice
    // those trailing params off (keeping facility_id + optional search pattern).
    const cancelledCountParams = cancelledParams.slice(0, cancelledSearch ? 2 : 1);

    // Build the trend chart query. Daily buckets for short ranges, monthly for
    // long ones. "all" mode omits the date floor entirely.
    const trendQuery = buildTrendQuery(range);

    // Pull the summary counts, trend chart data, and cancelled appointment details in parallel
    const [
      scheduledResult,
      cancelledResult,
      completedResult,
      newPatientsResult,
      newStaffResult,
      trendResult,
      cancelledDetailsResult,
      cancelledDetailsCountResult,
    ] = await Promise.all([
      pool.query(
        `
        -- "Upcoming" is forward-looking so it stays independent of the range filter.
        SELECT COUNT(*)::int AS count
        FROM appointments
        WHERE facility_id = $1
          AND (
            ${APPOINTMENT_STATUS_SQL}
          ) IN ('UPCOMING', 'COMING_SOON', 'IN_PROGRESS')
        `,
        [facilityId],
      ),
      pool.query(
        `
        SELECT COUNT(*)::int AS count
        FROM appointments
        WHERE facility_id = $1
          ${appointmentsRangeClause}
          AND (
            ${APPOINTMENT_STATUS_SQL}
          ) = 'CANCELLED'
        `,
        [facilityId],
      ),
      pool.query(
        `
        SELECT COUNT(*)::int AS count
        FROM appointments
        WHERE facility_id = $1
          ${appointmentsRangeClause}
          AND (
            ${APPOINTMENT_STATUS_SQL}
          ) = 'COMPLETED'
        `,
        [facilityId],
      ),
      pool.query(
        `
        SELECT COUNT(*)::int AS count
        FROM patients
        WHERE facility_id = $1
          ${patientsRangeClause}
        `,
        [facilityId],
      ),
      pool.query(
        `
        SELECT COUNT(*)::int AS count
        FROM staff_accounts
        WHERE facility_id = $1
          AND role IN ('NURSE', 'CAREGIVER')
          ${staffRangeClause}
        `,
        [facilityId],
      ),
      pool.query(trendQuery, [facilityId]),
      pool.query(
        `
        SELECT
          a.id,
          p.full_name AS patient_name,
          COALESCE(
            string_agg(DISTINCT sa.first_name || ' ' || sa.last_name, ', '),
            'Unassigned'
          ) AS caregiver_name,
          a.start_at,
          a.status
        FROM appointments a
        JOIN patients p
          ON p.id = a.patient_id
        LEFT JOIN patient_assignments pa
          ON pa.patient_id = a.patient_id
         AND pa.facility_id = a.facility_id
        LEFT JOIN staff_accounts sa
          ON sa.id = pa.staff_account_id
         AND sa.role IN ('NURSE', 'CAREGIVER')
        WHERE a.facility_id = $1
          AND a.status = 'CANCELLED'
          ${cancelledRangeClause}
          ${cancelledSearchClause}
        GROUP BY a.id, p.full_name, a.start_at, a.status
        ORDER BY a.start_at DESC
        LIMIT ${cancelledLimitParam} OFFSET ${cancelledOffsetParam}
        `,
        cancelledParams,
      ),
      pool.query(
        `
        SELECT COUNT(*)::int AS count
        FROM (
          SELECT a.id
          FROM appointments a
          JOIN patients p
            ON p.id = a.patient_id
          LEFT JOIN patient_assignments pa
            ON pa.patient_id = a.patient_id
           AND pa.facility_id = a.facility_id
          LEFT JOIN staff_accounts sa
            ON sa.id = pa.staff_account_id
           AND sa.role IN ('NURSE', 'CAREGIVER')
          WHERE a.facility_id = $1
            AND a.status = 'CANCELLED'
            ${cancelledRangeClause}
            ${cancelledSearchClause}
          GROUP BY a.id
        ) AS cancelled_rows
        `,
        cancelledCountParams,
      ),
    ]);

    const scheduledCount = scheduledResult.rows[0]?.count ?? 0;
    const cancelledCount = cancelledResult.rows[0]?.count ?? 0;
    const completedCount = completedResult.rows[0]?.count ?? 0;
    const cancelledFilteredCount = cancelledDetailsCountResult.rows[0]?.count ?? 0;
    // Keep total_pages at least 1 so the UI always has a valid "Page 1 of 1"
    // to render even when there are no cancelled appointments.
    const cancelledTotalPages = Math.max(
      Math.ceil(cancelledFilteredCount / cancelledLimit),
      1,
    );

    // Calculate completion/cancellation rates from finished appointments in the selected range
    const totalFinished = completedCount + cancelledCount;
    const completionRate =
      totalFinished > 0 ? Math.round((completedCount / totalFinished) * 100) : 0;
    const cancellationRate =
      totalFinished > 0 ? Math.round((cancelledCount / totalFinished) * 100) : 0;

    return res.json({
      ok: true,
      summary: {
        range: rangeKey,
        scheduled_count: scheduledCount,
        cancelled_count: cancelledCount,
        completed_count: completedCount,
        new_patients_month: newPatientsResult.rows[0]?.count ?? 0,
        new_staff_month: newStaffResult.rows[0]?.count ?? 0,
        completion_rate: completionRate,
        cancellation_rate: cancellationRate,
        // Trend chart data bucketed by day or month depending on range
        appointments_trend: trendResult.rows.map((row) => ({
          label: row.label,
          completed: row.completed,
          cancelled: row.cancelled,
        })),
        // Show which patient cancelled and their assigned caregiver(s)
        cancelled_recent: cancelledDetailsResult.rows.map((row) => ({
          id: row.id,
          patient_name: row.patient_name,
          caregiver_name: row.caregiver_name,
          start_at: row.start_at,
          status: row.status,
        })),
        cancelled_recent_pagination: {
          page: cancelledPage,
          limit: cancelledLimit,
          total: cancelledFilteredCount,
          total_pages: cancelledTotalPages,
          range: rangeKey,
          search: cancelledSearch,
        },
      },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Server error";
    return res.status(500).json({ ok: false, error: message });
  }
});

// Builds the SQL for the trend chart. Branches on bucket granularity because
// daily and monthly series need different floors, series generators, and group keys.
function buildTrendQuery(range: RangeConfig): string {
  if (range.bucket === "day") {
    const days = range.bucketCount ?? 7;
    return `
      WITH buckets AS (
        SELECT generate_series(
          date_trunc('day', NOW()) - INTERVAL '${days - 1} days',
          date_trunc('day', NOW()),
          INTERVAL '1 day'
        )::date AS bucket
      ),
      appointment_counts AS (
        SELECT
          start_at::date AS bucket,
          COUNT(*) FILTER (
            WHERE (
              ${APPOINTMENT_STATUS_SQL}
            ) = 'COMPLETED'
          )::int AS completed,
          COUNT(*) FILTER (
            WHERE (
              ${APPOINTMENT_STATUS_SQL}
            ) = 'CANCELLED'
          )::int AS cancelled
        FROM appointments
        WHERE facility_id = $1
          AND start_at >= date_trunc('day', NOW()) - INTERVAL '${days - 1} days'
        GROUP BY start_at::date
      )
      SELECT
        TO_CHAR(buckets.bucket, '${range.labelFormat}') AS label,
        COALESCE(appointment_counts.completed, 0) AS completed,
        COALESCE(appointment_counts.cancelled, 0) AS cancelled
      FROM buckets
      LEFT JOIN appointment_counts
        ON appointment_counts.bucket = buckets.bucket
      ORDER BY buckets.bucket
    `;
  }

  // Monthly bucketing: either the last N months or all months since the first
  // appointment. For "all time", fall back to the current month when the
  // facility has no appointments yet so generate_series still yields one bucket.
  const rangeFloor =
    range.bucketCount !== null
      ? `date_trunc('month', NOW()) - INTERVAL '${range.bucketCount - 1} months'`
      : `(
          SELECT COALESCE(
            date_trunc('month', MIN(start_at)),
            date_trunc('month', NOW())
          )
          FROM appointments
          WHERE facility_id = $1
        )`;

  return `
    WITH bounds AS (
      SELECT
        ${rangeFloor} AS start_month,
        date_trunc('month', NOW()) AS end_month
    ),
    buckets AS (
      SELECT generate_series(
        (SELECT start_month FROM bounds),
        (SELECT end_month FROM bounds),
        INTERVAL '1 month'
      )::date AS bucket
    ),
    appointment_counts AS (
      SELECT
        date_trunc('month', start_at)::date AS bucket,
        COUNT(*) FILTER (
          WHERE (
            ${APPOINTMENT_STATUS_SQL}
          ) = 'COMPLETED'
        )::int AS completed,
        COUNT(*) FILTER (
          WHERE (
            ${APPOINTMENT_STATUS_SQL}
          ) = 'CANCELLED'
        )::int AS cancelled
      FROM appointments
      WHERE facility_id = $1
        AND start_at >= (SELECT start_month FROM bounds)
      GROUP BY date_trunc('month', start_at)
    )
    SELECT
      TO_CHAR(buckets.bucket, '${range.labelFormat}') AS label,
      COALESCE(appointment_counts.completed, 0) AS completed,
      COALESCE(appointment_counts.cancelled, 0) AS cancelled
    FROM buckets
    LEFT JOIN appointment_counts
      ON appointment_counts.bucket = buckets.bucket
    ORDER BY buckets.bucket
  `;
}

export default router;
