import { fireEvent, render, screen } from "@testing-library/react";
import HomePage from "./page";

const pushMock = jest.fn();

jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock }),
}));

describe("Dashboard HomePage", () => {
  beforeEach(() => {
    pushMock.mockReset();
    jest.clearAllMocks();
  });

  test("renders admin summary cards and upcoming appointments", async () => {
    // url based fetch mock keeps this stable even if call order changes
    global.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/me")) {
        return {
          ok: true,
          json: async () => ({
            ok: true,
            user: {
              role: "ADMIN",
              email: "admin@beerehab.com",
              facility_id: "facility-1",
              sub: "admin-1",
            },
          }),
        } as Response;
      }

      if (url.includes("/api/patients")) {
        return {
          ok: true,
          json: async () => ({
            ok: true,
            patients: [{ id: "p1", full_name: "John Smith" }],
          }),
        } as Response;
      }

      if (url.includes("/api/appointments")) {
        return {
          ok: true,
          json: async () => ({
            ok: true,
            appointments: [
              {
                id: "a1",
                patient_name: "John Smith",
                room: "101",
                reason: "Checkup",
                start_at: new Date().toISOString(),
                end_at: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
                status: "UPCOMING",
              },
            ],
            total: 4,
            upcoming_total: 1,
          }),
        } as Response;
      }

      return {
        ok: true,
        json: async () => ({ ok: true }),
      } as Response;
    }) as unknown as typeof fetch;

    render(<HomePage />);

    expect(await screen.findByText(/total appointments/i)).toBeInTheDocument();
    expect(screen.getAllByText(/upcoming appointments/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/john smith/i)).toBeInTheDocument();
  });

  test("renders caregiver notifications and opens related appointment", async () => {
    // matches caregiver dashboard flow where notifications are fetched
    global.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/me")) {
        return {
          ok: true,
          json: async () => ({
            ok: true,
            user: {
              role: "CAREGIVER",
              email: "caregiver@beerehab.com",
              facility_id: "facility-1",
              sub: "caregiver-1",
            },
          }),
        } as Response;
      }

      if (url.includes("/api/patients")) {
        return {
          ok: true,
          json: async () => ({
            ok: true,
            patients: [{ id: "p1", full_name: "John Smith" }],
          }),
        } as Response;
      }

      if (url.includes("/api/appointments")) {
        return {
          ok: true,
          json: async () => ({
            ok: true,
            appointments: [],
            total: 0,
            upcoming_total: 0,
          }),
        } as Response;
      }

      if (url.includes("/api/notifications")) {
        return {
          ok: true,
          json: async () => ({
            ok: true,
            notifications: [
              {
                id: "n1",
                title: "Appointment Updated",
                body: "Doctor changed the appointment time",
                related_type: "appointment",
                related_id: "appt-1",
                read_at: null,
                created_at: new Date().toISOString(),
              },
            ],
          }),
        } as Response;
      }

      return {
        ok: true,
        json: async () => ({ ok: true }),
      } as Response;
    }) as unknown as typeof fetch;

    render(<HomePage />);

    expect(await screen.findByText(/recent notifications/i)).toBeInTheDocument();
    expect(screen.getByText(/appointment updated/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /open appointment/i }));

    expect(pushMock).toHaveBeenCalledWith("/dashboard/appointments?appointmentId=appt-1");
  });
});
