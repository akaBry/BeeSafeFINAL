import { render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import ReportsPage from "./page";

const pushMock = jest.fn();

jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock }),
}));

type MockChartProps = {
  children?: ReactNode;
};

// mock chart parts so this test stays focused on page data
jest.mock("recharts", () => ({
  ResponsiveContainer: ({ children }: MockChartProps) => <div>{children}</div>,
  BarChart: ({ children }: MockChartProps) => <div>{children}</div>,
  CartesianGrid: () => <div />,
  XAxis: () => <div />,
  YAxis: () => <div />,
  Tooltip: () => <div />,
  Legend: () => <div />,
  Bar: () => <div />,
  PieChart: ({ children }: MockChartProps) => <div>{children}</div>,
  Pie: ({ children }: MockChartProps) => <div>{children}</div>,
  Cell: () => <div />,
}));

describe("ReportsPage", () => {
  beforeEach(() => {
    pushMock.mockReset();
  });

  test("renders reports heading and summary content for admin", async () => {
    // first fetch is auth second fetch is report payload
    global.fetch = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ ok: true, user: { role: "ADMIN" } }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          summary: {
            range: "30d",
            scheduled_count: 3,
            cancelled_count: 1,
            completed_count: 2,
            new_patients_month: 1,
            new_staff_month: 1,
            completion_rate: 67,
            cancellation_rate: 33,
            appointments_trend: [],
            cancelled_recent: [],
            cancelled_recent_pagination: {
              page: 1,
              limit: 5,
              total: 0,
              total_pages: 1,
              range: "30d",
              search: "",
            },
          },
        }),
      }) as unknown as typeof fetch;

    render(<ReportsPage />);

    expect(
      screen.getByRole("heading", {
        name: /reports/i,
      }),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByText(/upcoming and ongoing appointments/i)).toBeInTheDocument(),
    );
  });
});
