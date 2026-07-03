jest.mock("../db", () => ({
  pool: {
    query: jest.fn(),
  },
}));

jest.mock("../middleware/requireAuth", () => ({
  requireAuth: (req: any, _res: any, next: any) => {
    req.user = {
      sub: req.header("x-test-sub"),
      facility_id: req.header("x-test-facility"),
    };
    next();
  },
}));

import { pool } from "../db";
import notificationsRouter from "./notifications";

const mockedPoolQuery = pool.query as jest.Mock;

// response helper with chainable express style methods
function createRes() {
  return {
    status: jest.fn().mockReturnThis(),
    json: jest.fn().mockReturnThis(),
  };
}

// pull handlers straight from router stack
function getHandlers(path: string, method: "get" | "patch") {
  const routeLayer = (notificationsRouter as any).stack.find(
    (layer: any) =>
      layer.route?.path === path && layer.route?.methods?.[method] === true,
  );
  if (!routeLayer) throw new Error(`Route ${method.toUpperCase()} ${path} not found`);
  const authMiddleware = routeLayer.route.stack[0].handle;
  const handler = routeLayer.route.stack[1].handle;
  return { authMiddleware, handler };
}

// run middleware and handler manually for isolated checks
async function callProtectedRoute(path: string, method: "get" | "patch", opts?: any) {
  const { authMiddleware, handler } = getHandlers(path, method);
  const req: any = {
    query: opts?.query ?? {},
    params: opts?.params ?? {},
    body: opts?.body ?? {},
    header: (name: string) => opts?.headers?.[name.toLowerCase()] ?? opts?.headers?.[name],
  };
  const res = createRes();
  await new Promise<void>((resolve, reject) => {
    authMiddleware(req, res, (err?: unknown) => {
      if (err) return reject(err);
      resolve();
    });
  });
  await handler(req, res);
  return res;
}

describe("notifications routes", () => {
  beforeEach(() => {
    jest.resetAllMocks();
  });

  test("GET /notifications returns 401 without auth context", async () => {
    const res = await callProtectedRoute("/notifications", "get", {
      headers: {},
    });
    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ ok: false, error: "Unauthenticated" });
  });

  test("GET /notifications returns list plus counts", async () => {
    mockedPoolQuery
      .mockResolvedValueOnce({
        rows: [{ id: "n1", title: "A", body: "B", read_at: null }],
      })
      .mockResolvedValueOnce({ rows: [{ count: 2 }] })
      .mockResolvedValueOnce({ rows: [{ count: 7 }] });

    const res = await callProtectedRoute("/notifications", "get", {
      headers: {
        "x-test-sub": "staff-1",
        "x-test-facility": "facility-1",
      },
      query: { limit: "10", offset: "5" },
    });

    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        ok: true,
        unread_count: 2,
        total_count: 7,
        limit: 10,
        offset: 5,
      }),
    );
    expect(mockedPoolQuery).toHaveBeenCalledTimes(3);
  });

  test("PATCH /notifications/:id/read returns 404 for missing notification", async () => {
    mockedPoolQuery.mockResolvedValueOnce({ rows: [] });

    const res = await callProtectedRoute("/notifications/:id/read", "patch", {
      headers: {
        "x-test-sub": "staff-1",
        "x-test-facility": "facility-1",
      },
      params: { id: "notif-1" },
    });

    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json).toHaveBeenCalledWith({
      ok: false,
      error: "Notification not found",
    });
  });

  test("PATCH /notifications/read-all returns number of updated rows", async () => {
    mockedPoolQuery.mockResolvedValueOnce({ rowCount: 3 });

    const res = await callProtectedRoute("/notifications/read-all", "patch", {
      headers: {
        "x-test-sub": "staff-1",
        "x-test-facility": "facility-1",
      },
    });

    expect(res.json).toHaveBeenCalledWith({ ok: true, updated: 3 });
  });
});
