jest.mock("../db", () => ({
  pool: {
    query: jest.fn(),
  },
}));

jest.mock("../middleware/requireAuth", () => ({
  requireAuth: (req: any, _res: any, next: any) => {
    req.user = {
      facility_id: req.header("x-test-facility") ?? "facility-1",
    };
    next();
  },
}));

jest.mock("../utils/appointmentManageEmail", () => ({
  sendAppointmentCompletedEmail: jest.fn(),
  sendAppointmentCancelledEmail: jest.fn(),
  sendAppointmentManageEmail: jest.fn(),
}));

jest.mock("../utils/sms", () => ({
  sendSms: jest.fn(),
}));

import { pool } from "../db";
import { sendAppointmentManageEmail } from "../utils/appointmentManageEmail";
import appointmentsRouter from "./appointments";

const mockedPoolQuery = pool.query as jest.Mock;
const mockedSendAppointmentManageEmail = sendAppointmentManageEmail as jest.Mock;

// tiny express style response mock for status and json checks
function createRes() {
  return {
    status: jest.fn().mockReturnThis(),
    json: jest.fn().mockReturnThis(),
  };
}

// grab handlers right from the router so tests stay fast
function getHandlers(path: string, method: "post") {
  const routeLayer = (appointmentsRouter as any).stack.find(
    (layer: any) =>
      layer.route?.path === path && layer.route?.methods?.[method] === true,
  );
  if (!routeLayer) throw new Error(`Route ${method.toUpperCase()} ${path} not found`);
  const authMiddleware = routeLayer.route.stack[0].handle;
  const handler = routeLayer.route.stack[1].handle;
  return { authMiddleware, handler };
}

// run auth then handler like express does
async function callPostAppointments(body: Record<string, unknown>) {
  const { authMiddleware, handler } = getHandlers("/appointments", "post");
  const req: any = {
    body,
    params: {},
    query: {},
    header: (name: string) => ({ "x-test-facility": "facility-1" } as any)[name],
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

describe("POST /appointments", () => {
  beforeEach(() => {
    jest.resetAllMocks();
  });

  test("rejects missing start/end", async () => {
    const res = await callPostAppointments({
      reason: "Checkup",
      room: "101",
      contact_email: "care@example.com",
    });
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({
      ok: false,
      error: "start_at and end_at are required",
    });
  });

  test("rejects internal appointment without room", async () => {
    const res = await callPostAppointments({
      start_at: "2026-04-20T10:00:00.000Z",
      end_at: "2026-04-20T11:00:00.000Z",
      reason: "Checkup",
      location_type: "INTERNAL",
      contact_email: "care@example.com",
      patient_id: "patient-1",
    });
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({
      ok: false,
      error: "room is required for internal appointments",
    });
  });

  test("rejects external appointment without address", async () => {
    const res = await callPostAppointments({
      start_at: "2026-04-20T10:00:00.000Z",
      end_at: "2026-04-20T11:00:00.000Z",
      reason: "Dialysis Treatment",
      location_type: "EXTERNAL",
      contact_email: "care@example.com",
      patient_id: "patient-1",
    });
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({
      ok: false,
      error: "external_address is required for external appointments",
    });
  });

  test("rejects when end_at is not after start_at", async () => {
    const res = await callPostAppointments({
      start_at: "2026-04-20T10:00:00.000Z",
      end_at: "2026-04-20T09:00:00.000Z",
      reason: "Checkup",
      room: "101",
      contact_email: "care@example.com",
      patient_id: "patient-1",
    });
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({
      ok: false,
      error: "end_at must be after start_at",
    });
  });

  test("creates appointment and returns 201 for valid internal payload", async () => {
    // first query returns the appointment second query gets patient name
    mockedPoolQuery
      .mockResolvedValueOnce({
        rows: [
          {
            id: "appt-1",
            patient_id: "patient-1",
            contact_email: "care@example.com",
            location_type: "INTERNAL",
            room: "101",
            reason: "Checkup",
            transportation_required: false,
            transportation_notes: null,
            transportation_pickup_at: null,
            start_at: "2026-04-20T10:00:00.000Z",
            end_at: "2026-04-20T11:00:00.000Z",
            reminder_minutes_before: 10,
            status: "UPCOMING",
          },
        ],
      })
      .mockResolvedValueOnce({
        rows: [{ full_name: "John Smith" }],
      });
    mockedSendAppointmentManageEmail.mockResolvedValueOnce({ sent: false });

    const res = await callPostAppointments({
      start_at: "2026-04-20T10:00:00.000Z",
      end_at: "2026-04-20T11:00:00.000Z",
      reason: "Checkup",
      room: "101",
      contact_email: "care@example.com",
      patient_id: "patient-1",
      location_type: "INTERNAL",
    });

    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        ok: true,
        manage_link_email_sent: false,
      }),
    );
  });
});
