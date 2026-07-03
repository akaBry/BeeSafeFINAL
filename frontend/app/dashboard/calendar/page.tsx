"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";

type AppointmentStatus =
  | "UPCOMING"
  | "COMING_SOON"
  | "IN_PROGRESS"
  | "COMPLETED"
  | "CANCELLED";

type Appointment = {
  id: string;
  patient_name: string;
  room: string | null;
  reason: string | null;
  start_at: string;
  end_at: string;
  status: AppointmentStatus;
};

const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:4000";

const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const DAY_START_HOUR = 6;
const DAY_END_HOUR = 22;
const PIXELS_PER_HOUR = 64;

// Gets the Monday of the week for a given date.
function startOfWeek(date: Date) {
  const d = new Date(date);
  const day = d.getDay();
  const mondayOffset = (day + 6) % 7;
  d.setDate(d.getDate() - mondayOffset);
  d.setHours(0, 0, 0, 0);
  return d;
}

// Adds or subtracts days from a date.
function addDays(date: Date, days: number) {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

// Formats a timestamp into a readable time like "2:30 PM".
function formatTime(value: string) {
  return new Date(value).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });
}

// Formats a date into a short label like "Apr 11".
function formatDay(value: Date) {
  return value.toLocaleDateString([], {
    month: "short",
    day: "numeric",
  });
}

// Gets how many minutes into the day a timestamp falls.
function minutesSinceMidnight(value: string) {
  const date = new Date(value);
  return date.getHours() * 60 + date.getMinutes();
}

// Converts a 24-hour number to a label like "2 PM".
function formatHourLabel(hour24: number) {
  const date = new Date();
  date.setHours(hour24, 0, 0, 0);
  return date.toLocaleTimeString([], { hour: "numeric" });
}

// Calendar page showing appointments in week, month, or day view.
export default function CalendarPage() {
  const router = useRouter();
  const [allAppointments, setAllAppointments] = useState<Appointment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [weekCursor, setWeekCursor] = useState<Date>(startOfWeek(new Date()));
  const [monthCursor, setMonthCursor] = useState<Date>(
    new Date(new Date().getFullYear(), new Date().getMonth(), 1),
  );
  const [selectedDay, setSelectedDay] = useState<Date>(new Date());
  const [viewMode, setViewMode] = useState<"week" | "today" | "month">("week");

  useEffect(() => {
    // Checks login, blocks admins, and loads all appointments.
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const meRes = await fetch(`${API_BASE}/api/me`, {
          credentials: "include",
        });
        if (!meRes.ok) {
          router.push("/login");
          return;
        }
        const meData = await meRes.json().catch(() => ({}));
        if (meData?.user?.role === "ADMIN") {
          router.push("/dashboard");
          return;
        }

        const res = await fetch(`${API_BASE}/api/appointments?limit=500`, {
          credentials: "include",
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data?.error ?? "Failed to load appointments");
        }

        const rows = (data?.appointments ?? []) as Array<{
          id: string;
          patient_name: string;
          room: string | null;
          reason: string | null;
          start_at: string;
          end_at: string;
          status: AppointmentStatus;
        }>;

        setAllAppointments(rows.filter((appt) => appt.status !== "CANCELLED"));
      } catch (err: unknown) {
        setError(
          err instanceof Error ? err.message : "Failed to load appointments",
        );
      } finally {
        setLoading(false);
      }
    }

    load();
  }, [router]);

  const weekDays = useMemo(
    () => Array.from({ length: 7 }, (_, i) => addDays(weekCursor, i)),
    [weekCursor],
  );

  const monthStart = useMemo(
    () => new Date(monthCursor.getFullYear(), monthCursor.getMonth(), 1),
    [monthCursor],
  );
  const monthEnd = useMemo(
    () => new Date(monthStart.getFullYear(), monthStart.getMonth() + 1, 1),
    [monthStart],
  );

  const weekStart = weekDays[0];
  const weekEnd = addDays(weekStart, 7);

  const appointmentsThisWeek = useMemo(() => {
    return allAppointments
      .filter((appt) => {
        const start = new Date(appt.start_at);
        return start >= weekStart && start < weekEnd;
      })
      .sort(
        (a, b) =>
          new Date(a.start_at).getTime() - new Date(b.start_at).getTime(),
      );
  }, [allAppointments, weekStart, weekEnd]);

  const grouped = useMemo(() => {
    const map = new Map<string, Appointment[]>();
    for (const appt of appointmentsThisWeek) {
      const key = new Date(appt.start_at).toDateString();
      const existing = map.get(key) ?? [];
      existing.push(appt);
      map.set(key, existing);
    }
    return map;
  }, [appointmentsThisWeek]);

  const appointmentsThisMonth = useMemo(() => {
    return allAppointments
      .filter((appt) => {
        const start = new Date(appt.start_at);
        return start >= monthStart && start < monthEnd;
      })
      .sort(
        (a, b) =>
          new Date(a.start_at).getTime() - new Date(b.start_at).getTime(),
      );
  }, [allAppointments, monthStart, monthEnd]);

  const monthWeeks = useMemo(() => {
    const weeks: Array<{ start: Date; end: Date; appointments: Appointment[] }> = [];
    let cursor = startOfWeek(monthStart);

    while (cursor < monthEnd) {
      const next = addDays(cursor, 7);
      const weekAppointments = appointmentsThisMonth.filter((appt) => {
        const start = new Date(appt.start_at);
        return start >= cursor && start < next;
      });

      weeks.push({
        start: new Date(cursor),
        end: next,
        appointments: weekAppointments,
      });

      cursor = next;
    }

    return weeks;
  }, [appointmentsThisMonth, monthEnd, monthStart]);

  const todayAppointments = useMemo(() => {
    const today = selectedDay;
    return allAppointments
      .filter((appt) => {
        const start = new Date(appt.start_at);
        return (
          start.getFullYear() === today.getFullYear() &&
          start.getMonth() === today.getMonth() &&
          start.getDate() === today.getDate()
        );
      })
      .sort(
        (a, b) =>
          new Date(a.start_at).getTime() - new Date(b.start_at).getTime(),
      );
  }, [allAppointments, selectedDay]);

  const dayStartMinutes = DAY_START_HOUR * 60;
  const dayEndMinutes = DAY_END_HOUR * 60;
  const totalHours = DAY_END_HOUR - DAY_START_HOUR;
  const timelineHeight = totalHours * PIXELS_PER_HOUR;
  const hourMarkers = Array.from({ length: totalHours + 1 }, (_, i) => DAY_START_HOUR + i);
  const periodLabel = useMemo(() => {
    if (viewMode === "month") {
      return monthStart.toLocaleDateString([], {
        month: "long",
        year: "numeric",
      });
    }

    if (viewMode === "week") {
      const weekEndInclusive = addDays(weekStart, 6);
      return `${formatDay(weekStart)} - ${formatDay(weekEndInclusive)}`;
    }

    return selectedDay.toLocaleDateString([], {
      weekday: "short",
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  }, [monthStart, selectedDay, viewMode, weekStart]);

  // Moves the calendar forward or backward by one day, week, or month.
  const movePeriod = (direction: -1 | 1) => {
    if (viewMode === "month") {
      setMonthCursor((prev) => {
        const moved = new Date(prev);
        moved.setMonth(moved.getMonth() + direction);
        return new Date(moved.getFullYear(), moved.getMonth(), 1);
      });
      return;
    }

    if (viewMode === "week") {
      setWeekCursor((prev) => addDays(prev, 7 * direction));
      return;
    }

    setSelectedDay((prev) => addDays(prev, direction));
  };

  return (
    <div className="rounded-3xl bg-white p-6 shadow-xl ring-1 ring-black/5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900">Calendar</h1>
          <p className="mt-1 text-sm text-slate-500">
            Caregiver schedule with all appointments.
          </p>
          <p className="mt-1 text-sm font-bold uppercase tracking-wide text-slate-500">
            {periodLabel}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setSelectedDay(new Date());
              setViewMode("today");
            }}
            className={`rounded-lg px-3 py-2 text-sm font-semibold ${
              viewMode === "today"
                ? "border border-blue-200 bg-blue-50 text-blue-700"
                : "border border-slate-300 text-slate-700 hover:bg-slate-50"
            }`}
          >
            Today
          </button>
          <button
            type="button"
            onClick={() => setViewMode("week")}
            className={`rounded-lg px-3 py-2 text-sm font-semibold ${
              viewMode === "week"
                ? "border border-blue-200 bg-blue-50 text-blue-700"
                : "border border-slate-300 text-slate-700 hover:bg-slate-50"
            }`}
          >
            Week
          </button>
          <button
            type="button"
            onClick={() => {
              const now = new Date();
              const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
              setViewMode("month");
              setMonthCursor(monthStart);
            }}
            className={`rounded-lg px-3 py-2 text-sm font-semibold ${
              viewMode === "month"
                ? "border border-blue-200 bg-blue-50 text-blue-700"
                : "border border-slate-300 text-slate-700 hover:bg-slate-50"
            }`}
          >
            Month
          </button>
          <button
            type="button"
            onClick={() => movePeriod(-1)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            Prev
          </button>
          <button
            type="button"
            onClick={() => movePeriod(1)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            Next
          </button>
        </div>
      </div>

      {loading && (
        <div className="mt-6 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600">
          Loading appointments...
        </div>
      )}

      {!loading && error && (
        <div className="mt-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {!loading && !error && viewMode === "week" && (
        <div className="mt-6 overflow-x-auto">
          <div className="min-w-[980px] rounded-xl border border-slate-200 bg-white">
            <div className="grid grid-cols-[72px_repeat(7,minmax(0,1fr))] border-b border-slate-200">
              <div className="border-r border-slate-200 bg-slate-50" />
              {weekDays.map((day, index) => (
                <div
                  key={day.toISOString()}
                  className="border-r border-slate-200 bg-slate-50 px-2 py-2 last:border-r-0"
                >
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    {DAY_NAMES[index]}
                  </div>
                  <div className="text-sm font-bold text-slate-900">{formatDay(day)}</div>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-[72px_repeat(7,minmax(0,1fr))]">
              <div className="relative border-r border-slate-200 bg-slate-50">
                <div style={{ height: timelineHeight }}>
                  {hourMarkers.map((hour) => {
                    const top = ((hour - DAY_START_HOUR) / totalHours) * timelineHeight;
                    return (
                      <div
                        key={hour}
                        className="absolute left-0 right-0"
                        style={{ top: `${top}px` }}
                      >
                        <div className="pr-2 text-right text-[10px] font-semibold text-slate-500">
                          {formatHourLabel(hour)}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {weekDays.map((day) => {
                const dayAppointments = (grouped.get(day.toDateString()) ?? []).filter(
                  (appt) => {
                    const start = minutesSinceMidnight(appt.start_at);
                    const end = minutesSinceMidnight(appt.end_at);
                    return end > dayStartMinutes && start < dayEndMinutes;
                  },
                );

                const timelineEvents = dayAppointments
                  .map((appt) => {
                    const start = minutesSinceMidnight(appt.start_at);
                    const endRaw = minutesSinceMidnight(appt.end_at);
                    const end = endRaw > start ? endRaw : start + 30;
                    const clippedStart = Math.max(start, dayStartMinutes);
                    const clippedEnd = Math.min(end, dayEndMinutes);
                    return {
                      appt,
                      start: clippedStart,
                      end: clippedEnd,
                    };
                  })
                  .filter((event) => event.end > event.start)
                  .sort((a, b) => (a.start - b.start) || (a.end - b.end));

                const laidOutEvents: Array<{
                  appt: Appointment;
                  start: number;
                  end: number;
                  col: number;
                  cols: number;
                }> = [];
                let group: Array<{ appt: Appointment; start: number; end: number }> = [];
                let groupEnd = -1;

                const flushGroup = () => {
                  if (group.length === 0) return;
                  const columnEnds: number[] = [];
                  const withCols = group.map((event) => {
                    let colIndex = columnEnds.findIndex((value) => value <= event.start);
                    if (colIndex === -1) {
                      colIndex = columnEnds.length;
                      columnEnds.push(event.end);
                    } else {
                      columnEnds[colIndex] = event.end;
                    }
                    return {
                      ...event,
                      col: colIndex,
                    };
                  });
                  const totalCols = Math.max(1, columnEnds.length);
                  laidOutEvents.push(
                    ...withCols.map((event) => ({
                      ...event,
                      cols: totalCols,
                    })),
                  );
                  group = [];
                  groupEnd = -1;
                };

                for (const event of timelineEvents) {
                  if (group.length === 0) {
                    group = [event];
                    groupEnd = event.end;
                    continue;
                  }
                  if (event.start < groupEnd) {
                    group.push(event);
                    groupEnd = Math.max(groupEnd, event.end);
                  } else {
                    flushGroup();
                    group = [event];
                    groupEnd = event.end;
                  }
                }
                flushGroup();

                return (
                  <div
                    key={day.toISOString()}
                    className="relative border-r border-slate-200 last:border-r-0"
                  >
                    <div className="relative" style={{ height: timelineHeight }}>
                      {hourMarkers.map((hour) => {
                        const top = ((hour - DAY_START_HOUR) / totalHours) * timelineHeight;
                        return (
                          <div
                            key={hour}
                            className="absolute left-0 right-0 border-t border-slate-100"
                            style={{ top: `${top}px` }}
                          />
                        );
                      })}

                      {laidOutEvents.map((event) => {
                        const top =
                          ((event.start - dayStartMinutes) / (dayEndMinutes - dayStartMinutes)) *
                          timelineHeight;
                        const height = Math.max(
                          26,
                          ((event.end - event.start) / (dayEndMinutes - dayStartMinutes)) *
                            timelineHeight,
                        );
                        const showTime = height >= 42;
                        const leftPct = (event.col / event.cols) * 100;
                        const widthPct = 100 / event.cols;

                        return (
                          <button
                            key={event.appt.id}
                            type="button"
                            onClick={() =>
                              router.push(
                                `/dashboard/appointments?appointmentId=${encodeURIComponent(event.appt.id)}`,
                              )
                            }
                            className="absolute overflow-hidden rounded-md border border-slate-200 bg-white/95 px-1.5 py-1 text-left shadow-sm transition hover:border-blue-300 hover:bg-blue-50/40"
                            style={{
                              top: `${top}px`,
                              height: `${height}px`,
                              left: `calc(${leftPct}% + 2px)`,
                              width: `calc(${widthPct}% - 4px)`,
                            }}
                            title={`${event.appt.patient_name} (${formatTime(event.appt.start_at)} - ${formatTime(event.appt.end_at)})`}
                          >
                            <div className="truncate text-[11px] font-bold text-slate-800">
                              {event.appt.patient_name}: {event.appt.reason ?? "No reason"}
                            </div>
                            {showTime && (
                              <div className="truncate text-[10px] font-semibold text-slate-700">
                                {formatTime(event.appt.start_at)} - {formatTime(event.appt.end_at)}
                              </div>
                            )}
                          </button>
                        );
                      })}

                      {dayAppointments.length === 0 && (
                        <div className="absolute inset-x-2 top-2 rounded border border-dashed border-slate-200 bg-slate-50 px-2 py-1 text-center text-[11px] text-slate-500">
                          No appointments
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {!loading && !error && viewMode === "month" && (
        <div className="mt-6">
          <div className="rounded-xl border border-slate-200 bg-white">
            <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50">
              {DAY_NAMES.map((name) => (
                <div
                  key={name}
                  className="border-r border-slate-200 px-1 py-2 text-center text-[10px] font-semibold uppercase tracking-wide text-slate-500 last:border-r-0 sm:px-2 sm:text-[11px]"
                >
                  {name}
                </div>
              ))}
            </div>

            {monthWeeks.map((week) => {
              const weekDaysForMonth = Array.from({ length: 7 }, (_, i) =>
                addDays(week.start, i),
              );
              const groupedWeek = new Map<string, Appointment[]>();
              for (const appt of week.appointments) {
                const key = new Date(appt.start_at).toDateString();
                const existing = groupedWeek.get(key) ?? [];
                existing.push(appt);
                groupedWeek.set(key, existing);
              }

              return (
                <div
                  key={week.start.toISOString()}
                  className="grid grid-cols-7 border-t border-slate-200"
                >
                  {weekDaysForMonth.map((day) => {
                    const inCurrentMonth = day.getMonth() === monthStart.getMonth();
                    const dayAppointments = groupedWeek.get(day.toDateString()) ?? [];
                    const countLabel =
                      dayAppointments.length === 1
                        ? "1 appointment"
                        : `${dayAppointments.length} appointments`;

                    return (
                      <button
                        key={day.toISOString()}
                        type="button"
                        onClick={() => {
                          setSelectedDay(new Date(day));
                          setViewMode("today");
                        }}
                        className={`min-h-[84px] border-r border-slate-200 p-1.5 text-left transition last:border-r-0 hover:bg-blue-50/40 sm:min-h-[92px] sm:p-2 ${
                          inCurrentMonth ? "bg-white" : "bg-slate-50"
                        }`}
                      >
                        <div
                          className={`text-[11px] font-bold sm:text-xs ${
                            inCurrentMonth ? "text-slate-900" : "text-slate-400"
                          }`}
                        >
                          {formatDay(day)}
                        </div>

                        {dayAppointments.length > 0 && (
                          <div className="mt-1 rounded border border-slate-200 bg-slate-50 px-1.5 py-1 text-[10px] font-semibold text-slate-600 sm:text-[11px]">
                            {countLabel}
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {!loading && !error && viewMode === "today" && (
        <div className="mt-6">
          {(() => {
            const timelineEvents = todayAppointments
              .map((appt) => {
                const start = minutesSinceMidnight(appt.start_at);
                const endRaw = minutesSinceMidnight(appt.end_at);
                const end = endRaw > start ? endRaw : start + 30;
                const clippedStart = Math.max(start, dayStartMinutes);
                const clippedEnd = Math.min(end, dayEndMinutes);
                return { appt, start: clippedStart, end: clippedEnd };
              })
              .filter((event) => event.end > event.start)
              .sort((a, b) => (a.start - b.start) || (a.end - b.end));

            const laidOutEvents: Array<{
              appt: Appointment;
              start: number;
              end: number;
              col: number;
              cols: number;
            }> = [];
            let group: Array<{ appt: Appointment; start: number; end: number }> = [];
            let groupEnd = -1;

            const flushGroup = () => {
              if (group.length === 0) return;
              const columnEnds: number[] = [];
              const withCols = group.map((event) => {
                let colIndex = columnEnds.findIndex((value) => value <= event.start);
                if (colIndex === -1) {
                  colIndex = columnEnds.length;
                  columnEnds.push(event.end);
                } else {
                  columnEnds[colIndex] = event.end;
                }
                return { ...event, col: colIndex };
              });
              const totalCols = Math.max(1, columnEnds.length);
              laidOutEvents.push(
                ...withCols.map((event) => ({
                  ...event,
                  cols: totalCols,
                })),
              );
              group = [];
              groupEnd = -1;
            };

            for (const event of timelineEvents) {
              if (group.length === 0) {
                group = [event];
                groupEnd = event.end;
                continue;
              }
              if (event.start < groupEnd) {
                group.push(event);
                groupEnd = Math.max(groupEnd, event.end);
              } else {
                flushGroup();
                group = [event];
                groupEnd = event.end;
              }
            }
            flushGroup();

            return (
              <div className="rounded-xl border border-slate-200 bg-white">
                <div className="grid grid-cols-[72px_minmax(0,1fr)] border-b border-slate-200">
                  <div className="border-r border-slate-200 bg-slate-50" />
                  <div className="bg-slate-50 px-2 py-2">
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      Day View
                    </div>
                    <div className="text-sm font-bold text-slate-900">
                      {formatDay(selectedDay)}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-[72px_minmax(0,1fr)]">
                  <div className="relative border-r border-slate-200 bg-slate-50">
                    <div style={{ height: timelineHeight }}>
                      {hourMarkers.map((hour) => {
                        const top = ((hour - DAY_START_HOUR) / totalHours) * timelineHeight;
                        return (
                          <div
                            key={hour}
                            className="absolute left-0 right-0"
                            style={{ top: `${top}px` }}
                          >
                            <div className="pr-2 text-right text-[10px] font-semibold text-slate-500">
                              {formatHourLabel(hour)}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div className="relative">
                    <div className="relative" style={{ height: timelineHeight }}>
                      {hourMarkers.map((hour) => {
                        const top = ((hour - DAY_START_HOUR) / totalHours) * timelineHeight;
                        return (
                          <div
                            key={hour}
                            className="absolute left-0 right-0 border-t border-slate-100"
                            style={{ top: `${top}px` }}
                          />
                        );
                      })}

                      {laidOutEvents.map((event) => {
                        const top =
                          ((event.start - dayStartMinutes) / (dayEndMinutes - dayStartMinutes)) *
                          timelineHeight;
                        const height = Math.max(
                          26,
                          ((event.end - event.start) / (dayEndMinutes - dayStartMinutes)) *
                            timelineHeight,
                        );
                        const showTime = height >= 42;
                        const leftPct = (event.col / event.cols) * 100;
                        const widthPct = 100 / event.cols;

                        return (
                          <button
                            key={event.appt.id}
                            type="button"
                            onClick={() =>
                              router.push(
                                `/dashboard/appointments?appointmentId=${encodeURIComponent(event.appt.id)}`,
                              )
                            }
                            className="absolute overflow-hidden rounded-md border border-slate-200 bg-white/95 px-1.5 py-1 text-left shadow-sm transition hover:border-blue-300 hover:bg-blue-50/40"
                            style={{
                              top: `${top}px`,
                              height: `${height}px`,
                              left: `calc(${leftPct}% + 2px)`,
                              width: `calc(${widthPct}% - 4px)`,
                            }}
                            title={`${event.appt.patient_name} (${formatTime(event.appt.start_at)} - ${formatTime(event.appt.end_at)})`}
                          >
                            <div className="truncate text-[11px] font-bold text-slate-800">
                              {event.appt.patient_name}: {event.appt.reason ?? "No reason"}
                            </div>
                            {showTime && (
                              <div className="truncate text-[10px] font-semibold text-slate-700">
                                {formatTime(event.appt.start_at)} - {formatTime(event.appt.end_at)}
                              </div>
                            )}
                          </button>
                        );
                      })}

                      {laidOutEvents.length === 0 && (
                        <div className="absolute inset-x-2 top-2 rounded border border-dashed border-slate-200 bg-slate-50 px-2 py-1 text-center text-[11px] text-slate-500">
                          No appointments scheduled for today.
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}
        </div>
      )}
    </div>
  );
}
