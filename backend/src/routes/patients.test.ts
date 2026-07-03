jest.mock("../db", () => ({
  pool: {
    query: jest.fn(),
  },
}));

jest.mock("../middleware/requireAuth", () => ({
  requireAuth: (req: any, _res: any, next: any) => {
    req.user = {
      sub: req.header("x-test-sub") ?? "staff-1",
      role: req.header("x-test-role") ?? "ADMIN",
      facility_id: req.header("x-test-facility") ?? "facility-1",
    };
    next();
  },
}));

import { pool } from "../db";
import patientsRouter from "./patients";

const mockedPoolQuery = pool.query as jest.Mock;

// shared response mock for route tests
function createRes() {
  return { status: jest.fn().mockReturnThis(), json: jest.fn().mockReturnThis() };
}

// grab handlers from router so we skip spinning up a server
function getHandlers(path: string, method: "get" | "post" | "patch") {
  const routeLayer = (patientsRouter as any).stack.find(
    (layer: any) => layer.route?.path === path && layer.route?.methods?.[method] === true,
  );
  if (!routeLayer) throw new Error(`Route ${method.toUpperCase()} ${path} not found`);
  return { authMiddleware: routeLayer.route.stack[0].handle, handler: routeLayer.route.stack[1].handle };
}

// run auth first then route handler
async function callRoute(path: string, method: "get" | "post" | "patch", opts?: any) {
  const { authMiddleware, handler } = getHandlers(path, method);
  const req: any = {
    query: opts?.query ?? {},
    body: opts?.body ?? {},
    params: opts?.params ?? {},
    header: (name: string) => opts?.headers?.[name.toLowerCase()] ?? opts?.headers?.[name],
  };
  const res = createRes();
  await new Promise<void>((resolve, reject) =>
    authMiddleware(req, res, (err?: unknown) => (err ? reject(err) : resolve())),
  );
  await handler(req, res);
  return res;
}

describe("patients routes", () => {
  beforeEach(() => jest.resetAllMocks());

  test("GET / returns patient list for ADMIN", async () => {
    mockedPoolQuery
      .mockResolvedValueOnce({ rows: [{ total: 2 }] })
      .mockResolvedValueOnce({ rows: [{ id: "p1", full_name: "John Smith" }] });

    const res = await callRoute("/", "get", {
      headers: { "x-test-role": "ADMIN" },
      query: { limit: "10", offset: "0" },
    });

    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ ok: true, total: 2, limit: 10, offset: 0 }),
    );
  });

  test("POST / blocks non-admin create", async () => {
    const res = await callRoute("/", "post", {
      headers: { "x-test-role": "CAREGIVER" },
      body: { full_name: "John Smith", caregiver_ids: ["staff-2"] },
    });

    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith({ error: "Only admins can create patients" });
  });

  test("POST / requires caregiver assignment", async () => {
    const res = await callRoute("/", "post", {
      headers: { "x-test-role": "ADMIN" },
      body: { full_name: "John Smith", caregiver_ids: [] },
    });

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ error: "At least one caregiver must be assigned" });
  });

  test("PATCH /:id updates patient data for assigned caregiver", async () => {
    // assignment check then patient update then caregiver readback
    mockedPoolQuery
      .mockResolvedValueOnce({ rowCount: 1, rows: [{ exists: 1 }] })
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [{ id: "p1", full_name: "John Updated", date_of_birth: "1995-02-13" }],
      })
      .mockResolvedValueOnce({ rows: [{ staff_account_id: "staff-1" }] });

    const res = await callRoute("/:id", "patch", {
      headers: { "x-test-role": "CAREGIVER", "x-test-sub": "staff-1" },
      params: { id: "p1" },
      body: {
        full_name: "John Updated",
        date_of_birth: "1995-02-13",
      },
    });

    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        ok: true,
        patient: expect.objectContaining({
          id: "p1",
          full_name: "John Updated",
          caregiver_ids: ["staff-1"],
        }),
      }),
    );
  });
});
