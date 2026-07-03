jest.mock("../db", () => ({
  pool: {
    query: jest.fn(),
  },
}));

jest.mock("../middleware/requireAuth", () => ({
  requireAuth: (req: any, _res: any, next: any) => {
    req.user = {
      role: req.header("x-test-role") ?? "ADMIN",
      facility_id: req.header("x-test-facility") ?? "facility-1",
    };
    next();
  },
}));

import { pool } from "../db";
import reportsRouter from "./reports";

const mockedQuery = pool.query as jest.Mock;

function createRes() {
  return {
    status: jest.fn().mockReturnThis(),
    json: jest.fn().mockReturnThis(),
  };
}

function getSummaryHandlers() {
  const summaryLayer = (reportsRouter as any).stack.find(
    (layer: any) =>
      layer.route?.path === "/summary" && layer.route.methods?.get === true,
  );
  if (!summaryLayer) {
    throw new Error("Could not find GET /summary route handler.");
  }

  const authMiddleware = summaryLayer.route.stack[0].handle;
  const summaryHandler = summaryLayer.route.stack[1].handle;
  return { authMiddleware, summaryHandler };
}

async function callSummaryRoute({
  query = {},
  headers = {},
}: {
  query?: Record<string, string>;
  headers?: Record<string, string>;
}) {
  const { authMiddleware, summaryHandler } = getSummaryHandlers();
  const req: any = {
    query,
    cookies: {},
    header: (name: string) => headers[name.toLowerCase()] ?? headers[name],
  };
  const res = createRes();

  await new Promise<void>((resolve, reject) => {
    authMiddleware(req, res, (err?: unknown) => {
      if (err) return reject(err);
      return resolve();
    });
  });

  await summaryHandler(req, res);
  return { req, res };
}

describe("GET /api/reports/summary", () => {
  beforeEach(() => {
    mockedQuery.mockReset();
  });

  test("blocks non-admin users", async () => {
    const { res } = await callSummaryRoute({
      headers: { "x-test-role": "CAREGIVER" },
    });

    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith({
      ok: false,
      error: "Admin access required",
    });
    expect(mockedQuery).not.toHaveBeenCalled();
  });

  test("returns summary and pagination for admin users", async () => {
    mockedQuery
      .mockResolvedValueOnce({ rows: [{ count: 9 }] }) // scheduled
      .mockResolvedValueOnce({ rows: [{ count: 3 }] }) // cancelled
      .mockResolvedValueOnce({ rows: [{ count: 7 }] }) // completed
      .mockResolvedValueOnce({ rows: [{ count: 4 }] }) // new patients
      .mockResolvedValueOnce({ rows: [{ count: 2 }] }) // new staff
      .mockResolvedValueOnce({
        rows: [
          { label: "Mon", completed: 2, cancelled: 1 },
          { label: "Tue", completed: 0, cancelled: 0 },
        ],
      })
      .mockResolvedValueOnce({
        rows: [
          {
            id: "appt-1",
            patient_name: "John Smith",
            caregiver_name: "Jerry Rice",
            start_at: "2026-04-20T15:00:00.000Z",
            status: "CANCELLED",
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [{ count: 11 }] }); // filtered total

    const { res } = await callSummaryRoute({
      query: {
        range: "14d",
        cancelled_search: "john",
        cancelled_page: "2",
        cancelled_limit: "200",
      },
      headers: {
        "x-test-role": "ADMIN",
        "x-test-facility": "facility-9",
      },
    });

    const responseBody = res.json.mock.calls[0][0];
    expect(responseBody.ok).toBe(true);
    expect(responseBody.summary).toMatchObject({
      range: "14d",
      scheduled_count: 9,
      cancelled_count: 3,
      completed_count: 7,
      new_patients_month: 4,
      new_staff_month: 2,
      completion_rate: 70,
      cancellation_rate: 30,
      cancelled_recent_pagination: {
        page: 2,
        limit: 20,
        total: 11,
        total_pages: 1,
        range: "14d",
        search: "john",
      },
    });
    expect(responseBody.summary.appointments_trend).toHaveLength(2);
    expect(responseBody.summary.cancelled_recent).toHaveLength(1);

    expect(mockedQuery).toHaveBeenCalledTimes(8);
    expect(mockedQuery).toHaveBeenCalledWith(
      expect.stringContaining("LIMIT $3 OFFSET $4"),
      ["facility-9", "%john%", 20, 20],
    );
  });

  test("returns 500 when the database call fails", async () => {
    mockedQuery.mockRejectedValueOnce(new Error("db exploded"));

    const { res } = await callSummaryRoute({
      headers: { "x-test-role": "ADMIN" },
    });

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ ok: false, error: "db exploded" });
  });
});
