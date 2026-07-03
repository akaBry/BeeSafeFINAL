import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import CalendarPage from "./page";

const pushMock = jest.fn();

jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock }),
}));

describe("Dashboard CalendarPage", () => {
  beforeEach(() => {
    pushMock.mockReset();
  });

  test("redirects admin users away from caregiver calendar", async () => {
    // admins get redirected this page is for caregivers
    global.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/me")) {
        return {
          ok: true,
          json: async () => ({ ok: true, user: { role: "ADMIN" } }),
        } as Response;
      }
      return { ok: true, json: async () => ({ ok: true, appointments: [] }) } as Response;
    }) as unknown as typeof fetch;

    render(<CalendarPage />);

    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith("/dashboard");
    });
  });

  test("renders week calendar with appointment data for caregiver", async () => {
    // fixed one hour appointment so timeline rendering is easy to assert
    const now = new Date();
    const start = new Date(now);
    start.setHours(9, 0, 0, 0);
    const end = new Date(now);
    end.setHours(10, 0, 0, 0);

    global.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/me")) {
        return {
          ok: true,
          json: async () => ({ ok: true, user: { role: "CAREGIVER" } }),
        } as Response;
      }
      return {
        ok: true,
        json: async () => ({
          ok: true,
          appointments: [
            {
              id: "appt-1",
              patient_name: "John Smith",
              room: "101",
              reason: "Checkup",
              start_at: start.toISOString(),
              end_at: end.toISOString(),
              status: "UPCOMING",
            },
          ],
        }),
      } as Response;
    }) as unknown as typeof fetch;

    render(<CalendarPage />);

    expect(screen.getByRole("heading", { name: /calendar/i })).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText(/john smith: checkup/i)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /today/i })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /week/i })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /month/i })).toBeInTheDocument();
    });
  });

  test("shows empty-state message in today view when no appointments exist", async () => {
    // empty state check for days with no same day appointments
    global.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/me")) {
        return {
          ok: true,
          json: async () => ({ ok: true, user: { role: "CAREGIVER" } }),
        } as Response;
      }
      return {
        ok: true,
        json: async () => ({ ok: true, appointments: [] }),
      } as Response;
    }) as unknown as typeof fetch;

    render(<CalendarPage />);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /today/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /today/i }));

    await waitFor(() => {
      expect(screen.getByText(/no appointments scheduled for today\./i)).toBeInTheDocument();
    });
  });
});
