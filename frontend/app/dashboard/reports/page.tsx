"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ResponsiveContainer,
  BarChart,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  Bar,
  PieChart,
  Pie,
  Cell,
} from "recharts";

const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:4000";

type UserClaims = {
  role: "ADMIN" | "NURSE" | "CAREGIVER";
};

type MeResponse = {
  ok: boolean;
  user?: UserClaims;
};

type ReportsSummary = {
  range: string;
  scheduled_count: number;
  cancelled_count: number;
  completed_count: number;
  new_patients_month: number;
  new_staff_month: number;
  completion_rate: number;
  cancellation_rate: number;
  appointments_trend: {
    label: string;
    completed: number;
    cancelled: number;
  }[];
  cancelled_recent: {
    id: string;
    patient_name: string;
    caregiver_name: string;
    start_at: string;
    status: string;
  }[];
  cancelled_recent_pagination: {
    page: number;
    limit: number;
    total: number;
    total_pages: number;
    range: string;
    search: string;
  };
};

type RangeOption = {
  value: string;
  label: string;
  // Short phrasing reused in stat card subcopy (e.g. "in the last 7 days")
  phrase: string;
  // Title fragment used in the trend chart header
  chartTitle: string;
};

const RANGE_OPTIONS: RangeOption[] = [
  {
    value: "7d",
    label: "Last 7 days",
    phrase: "in the last 7 days",
    chartTitle: "Last 7 Days",
  },
  {
    value: "14d",
    label: "Last 14 days",
    phrase: "in the last 14 days",
    chartTitle: "Last 14 Days",
  },
  {
    value: "30d",
    label: "Last 30 days",
    phrase: "in the last 30 days",
    chartTitle: "Last 30 Days",
  },
  {
    value: "1y",
    label: "Last year",
    phrase: "in the last year",
    chartTitle: "Last 12 Months",
  },
  {
    value: "all",
    label: "All time",
    phrase: "all time",
    chartTitle: "All Time",
  },
];

// Falls back to the "30d" option (index 2) so the UI stays consistent with
// the backend's default range when an unknown value is passed in.
function getRangeOption(value: string): RangeOption {
  return (
    RANGE_OPTIONS.find((option) => option.value === value) ?? RANGE_OPTIONS[2]
  );
}

function StatCard({
  label,
  value,
  changeText,
  changePositive = true,
}: {
  label: string;
  value: number | string;
  changeText?: string;
  changePositive?: boolean;
}) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="text-sm font-medium leading-5 text-slate-500">{label}</div>

      <div className="mt-4">
        <div className="text-4xl font-extrabold leading-none text-slate-900">
          {value}
        </div>

        {changeText ? (
          <div
            className={`mt-2 text-sm font-medium leading-5 ${
              changePositive ? "text-emerald-700" : "text-red-600"
            }`}
          >
            {changeText}
          </div>
        ) : null}
      </div>
    </div>
  );
}

export default function ReportsPage() {
  const router = useRouter();
  const [summary, setSummary] = useState<ReportsSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Global range filter that controls the stat cards, trend chart, and the
  // recently cancelled appointments list.
  const [range, setRange] = useState("30d");

  const [cancelledSearchInput, setCancelledSearchInput] = useState("");
  const [cancelledSearch, setCancelledSearch] = useState("");
  const [cancelledPage, setCancelledPage] = useState(1);
  const cancelledLimit = 5;

  const loadSummary = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);

      // Make sure the current user is logged in and allowed to view reports
      const meRes = await fetch(`${API_BASE}/api/me`, {
        credentials: "include",
      });
      if (!meRes.ok) {
        router.push("/login");
        return;
      }

      const meData = (await meRes.json().catch(() => ({}))) as MeResponse;
      if (meData.user?.role !== "ADMIN") {
        router.push("/dashboard");
        return;
      }

      const params = new URLSearchParams({
        range,
        cancelled_search: cancelledSearch,
        cancelled_page: String(cancelledPage),
        cancelled_limit: String(cancelledLimit),
      });

      // Pull analytics summary data for the reports page
      // Keep request params explicit so pagination/search don't drift from backend state.
      const res = await fetch(
        `${API_BASE}/api/reports/summary?${params.toString()}`,
        {
          credentials: "include",
        },
      );

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        throw new Error(data?.error || "Failed to load reports");
      }

      setSummary(data.summary ?? null);
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Failed to load reports";
      setError(message);
      setSummary(null);
    } finally {
      setLoading(false);
    }
  }, [cancelledPage, cancelledSearch, range, router]);

  // loadSummary is memoized on range, search, and page, so this re-runs
  // whenever any filter changes.
  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  // Used by the donut chart to compare completed vs cancelled outcomes
  const donutData = [
    { name: "Completed", value: summary?.completed_count ?? 0 },
    { name: "Cancelled", value: summary?.cancelled_count ?? 0 },
  ];

  const donutColors = ["#2563eb", "#93c5fd"];

  const currentRange = getRangeOption(range);

  // Changing the range shrinks or grows the cancelled list, so reset to page 1
  // to avoid landing on a page that no longer exists.
  function handleRangeChange(e: React.ChangeEvent<HTMLSelectElement>) {
    setRange(e.target.value);
    setCancelledPage(1);
  }

  function handleCancelledSearchSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setCancelledPage(1);
    setCancelledSearch(cancelledSearchInput.trim());
  }

  function handlePreviousCancelledPage() {
    if (!summary) return;
    if (summary.cancelled_recent_pagination.page > 1) {
      setCancelledPage(summary.cancelled_recent_pagination.page - 1);
    }
  }

  function handleNextCancelledPage() {
    if (!summary) return;
    if (
      summary.cancelled_recent_pagination.page <
      summary.cancelled_recent_pagination.total_pages
    ) {
      setCancelledPage(summary.cancelled_recent_pagination.page + 1);
    }
  }

  return (
    <div className="rounded-3xl bg-white p-6 shadow-xl ring-1 ring-black/5">
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900">Reports</h1>
          <p className="mt-1 text-sm text-slate-500">
            View analytics and performance metrics for your facility.
          </p>
        </div>

        <div className="w-full md:w-56">
          <label
            htmlFor="reports-range"
            className="block text-xs font-medium uppercase tracking-wide text-slate-500"
          >
            Time range
          </label>
          <select
            id="reports-range"
            value={range}
            onChange={handleRangeChange}
            className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 shadow-sm focus:border-slate-400 focus:outline-none"
          >
            {RANGE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {loading && (
        <div className="mt-6 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600">
          Loading reports...
        </div>
      )}

      {error && (
        <div className="mt-6 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {!loading && !error && summary && (
        <>
          <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-5">
            <StatCard
              label="Upcoming and Ongoing Appointments"
              value={summary.scheduled_count}
            />
            <StatCard
              label={`Cancelled Appointments (${currentRange.label})`}
              value={summary.cancelled_count}
            />
            <StatCard
              label={`Completed Appointments (${currentRange.label})`}
              value={summary.completed_count}
            />
            <StatCard
              label={`New Patients (${currentRange.label})`}
              value={summary.new_patients_month}
            />
            <StatCard
              label={`New Staff (${currentRange.label})`}
              value={summary.new_staff_month}
            />
          </div>

          <div className="mt-6 grid grid-cols-1 gap-4 xl:grid-cols-3">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm xl:col-span-2">
              <div className="mb-4">
                <h2 className="text-xl font-bold text-slate-900">
                  Completed and Cancelled Appointments ({currentRange.chartTitle})
                </h2>
              </div>

              <div className="h-80 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={summary.appointments_trend}
                    margin={{ top: 10, right: 10, left: -20, bottom: 0 }}
                  >
                    <CartesianGrid vertical={false} stroke="#e2e8f0" />
                    <XAxis dataKey="label" tickLine={false} axisLine={false} />
                    <YAxis
                      allowDecimals={false}
                      tickLine={false}
                      axisLine={false}
                    />
                    <Tooltip />
                    <Legend />
                    <Bar
                      dataKey="completed"
                      fill="#2563eb"
                      radius={[6, 6, 0, 0]}
                      name="Completed"
                    />
                    <Bar
                      dataKey="cancelled"
                      fill="#93c5fd"
                      radius={[6, 6, 0, 0]}
                      name="Cancelled"
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="mb-4">
                <h2 className="text-xl font-bold text-slate-900">
                  Completed vs Cancelled Appointments
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  Based on appointment outcomes {currentRange.phrase}.
                </p>
              </div>

              <div className="h-80 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={donutData}
                      cx="50%"
                      cy="50%"
                      innerRadius={65}
                      outerRadius={95}
                      paddingAngle={3}
                      dataKey="value"
                    >
                      {donutData.map((entry, index) => (
                        <Cell key={entry.name} fill={donutColors[index]} />
                      ))}
                    </Pie>

                    <Tooltip />
                    <Legend verticalAlign="bottom" height={36} />

                    <text
                      x="50%"
                      y="47%"
                      textAnchor="middle"
                      dominantBaseline="middle"
                      className="fill-slate-900"
                      style={{ fontSize: "32px", fontWeight: 800 }}
                    >
                      {summary.completion_rate}%
                    </text>

                    <text
                      x="50%"
                      y="57%"
                      textAnchor="middle"
                      dominantBaseline="middle"
                      className="fill-slate-500"
                      style={{ fontSize: "14px", fontWeight: 500 }}
                    >
                      Completed
                    </text>
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div>
              <h2 className="text-xl font-bold text-slate-900">
                Recently Cancelled Appointments
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                View which patient cancelled and their assigned caregiver
                {" "}{currentRange.phrase}.
              </p>
            </div>

            <form
              onSubmit={handleCancelledSearchSubmit}
              className="mt-4 flex flex-col gap-3 md:flex-row"
            >
              <input
                type="text"
                value={cancelledSearchInput}
                onChange={(e) => setCancelledSearchInput(e.target.value)}
                placeholder="Search patients or caregivers..."
                className="flex-1 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm text-slate-700 shadow-sm focus:border-slate-400 focus:outline-none"
              />
              <button
                type="submit"
                className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50"
              >
                Search
              </button>
            </form>

            <div className="mt-4">
              {summary.cancelled_recent.length === 0 ? (
                <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600">
                  No cancelled appointments to display.
                </div>
              ) : (
                <div className="space-y-3">
                  {summary.cancelled_recent.map((appt) => (
                    <div
                      key={appt.id}
                      className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-4 py-3"
                    >
                      <div>
                        <div className="font-semibold text-slate-900">
                          {appt.patient_name}
                        </div>
                        <div className="mt-1 text-sm text-slate-500">
                          Caregiver: {appt.caregiver_name}
                        </div>
                      </div>

                      <div className="text-right">
                        <div className="text-sm font-medium text-red-600">
                          Cancelled
                        </div>
                        <div className="mt-1 text-xs text-slate-500">
                          {new Date(appt.start_at).toLocaleDateString()}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="mt-4 flex items-center justify-between border-t border-slate-200 pt-4">
              <button
                type="button"
                onClick={handlePreviousCancelledPage}
                disabled={summary.cancelled_recent_pagination.page <= 1}
                className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 shadow-sm disabled:cursor-not-allowed disabled:opacity-50"
              >
                Previous
              </button>

              <div className="text-sm text-slate-600">
                Page {summary.cancelled_recent_pagination.page} of{" "}
                {summary.cancelled_recent_pagination.total_pages}
              </div>

              <button
                type="button"
                onClick={handleNextCancelledPage}
                disabled={
                  summary.cancelled_recent_pagination.page >=
                  summary.cancelled_recent_pagination.total_pages
                }
                className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 shadow-sm disabled:cursor-not-allowed disabled:opacity-50"
              >
                Next
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
