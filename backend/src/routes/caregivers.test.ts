jest.mock("../db", () => ({
  pool: {
    query: jest.fn(),
  },
}));

jest.mock("../middleware/requireAuth", () => ({
  requireAuth: (req: any, _res: any, next: any) => {
    req.user = {
      sub: req.header("x-test-sub") ?? "admin-1",
      role: req.header("x-test-role") ?? "ADMIN",
      facility_id: req.header("x-test-facility") ?? "facility-1",
    };
    next();
  },
}));

import { pool } from "../db";
import caregiversRouter from "./caregivers";

const mockedPoolQuery = pool.query as jest.Mock;

// small response mock for direct handler tests
function createRes() {
  return { status: jest.fn().mockReturnThis(), json: jest.fn().mockReturnThis() };
}

// find auth middleware and handler for this route
function getHandlers(path: string, method: "get" | "post") {
  const routeLayer = (caregiversRouter as any).stack.find(
    (layer: any) => layer.route?.path === path && layer.route?.methods?.[method] === true,
  );
  if (!routeLayer) throw new Error(`Route ${method.toUpperCase()} ${path} not found`);
  return { authMiddleware: routeLayer.route.stack[0].handle, handler: routeLayer.route.stack[1].handle };
}

// run caregiver route in process no server needed
async function callRoute(path: string, method: "get" | "post", opts?: any) {
  const { authMiddleware, handler } = getHandlers(path, method);
  const req: any = {
    params: opts?.params ?? {},
    query: opts?.query ?? {},
    body: opts?.body ?? {},
    header: (name: string) => opts?.headers?.[name.toLowerCase()] ?? opts?.headers?.[name],
  };
  const res = createRes();
  await new Promise<void>((resolve, reject) =>
    authMiddleware(req, res, (err?: unknown) => (err ? reject(err) : resolve())),
  );
  await handler(req, res);
  return res;
}

describe("caregivers routes", () => {
  beforeEach(() => jest.resetAllMocks());

  test("GET / blocks non-admin", async () => {
    const res = await callRoute("/", "get", { headers: { "x-test-role": "NURSE" } });
    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith({ error: "Forbidden" });
  });

  test("GET / returns caregivers for admin", async () => {
    mockedPoolQuery.mockResolvedValueOnce({
      rows: [{ id: "c1", full_name: "Jerry Rice", email: "care@x.com", role: "CAREGIVER" }],
    });

    const res = await callRoute("/", "get", { headers: { "x-test-role": "ADMIN" } });

    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ ok: true, caregivers: expect.any(Array) }),
    );
  });

  test("POST /invitations validates required fields", async () => {
    const res = await callRoute("/invitations", "post", {
      body: { firstName: "", lastName: "", email: "", role: "" },
    });

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({
      error: "First name, last name, email, and role are required",
    });
  });

  test("POST /invitations validates role", async () => {
    const res = await callRoute("/invitations", "post", {
      body: {
        firstName: "Jerry",
        lastName: "Rice",
        email: "care@x.com",
        role: "DOCTOR",
      },
    });

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ error: "Role must be NURSE or CAREGIVER" });
  });
});
