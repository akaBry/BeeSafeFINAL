"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

type UserClaims = {
  sub: string;
  role: "ADMIN" | "NURSE" | "CAREGIVER";
  facility_id: string;
  email: string;
  first_name?: string | null;
  last_name?: string | null;
};

type MeResponse = {
  ok: boolean;
  user: UserClaims;
  facility_name?: string | null;
};

type Patient = {
  id: string;
  full_name: string;
  date_of_birth: string | null;
};

type Appointment = {
  id: string;
  patient_name: string;
  room: string | null;
  reason: string | null;
  start_at: string;
  end_at: string;
  status: "UPCOMING" | "COMING_SOON" | "IN_PROGRESS" | "COMPLETED" | "CANCELLED";
};

type AppNotification = {
  id: string;
  title: string;
  body: string;
  related_type: string | null;
  related_id: string | null;
  read_at: string | null;
  created_at: string;
};

const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:4000";

// Merges class name strings, filtering out falsy values.
function cn(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(" ");
}

// Renders a color-coded pill badge for an appointment status.
function Badge({ status }: { status: Appointment["status"] }) {
  const toneClasses =
    status === "COMPLETED"
      ? "bg-emerald-50 text-emerald-700 ring-emerald-200"
      : status === "IN_PROGRESS"
        ? "bg-blue-50 text-blue-700 ring-blue-200"
        : status === "COMING_SOON"
          ? "bg-amber-50 text-amber-700 ring-amber-200"
          : status === "CANCELLED"
            ? "bg-rose-50 text-rose-700 ring-rose-200"
            : "bg-slate-100 text-slate-700 ring-slate-200";

  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold ring-1 ring-inset",
        toneClasses,
      )}
    >
      {status.replaceAll("_", " ")}
    </span>
  );
}

// Displays a stat value and label; renders as a clickable button when onClick is provided.
function StatCard({
  value,
  label,
  onClick,
}: {
  value: string;
  label: string;
  onClick?: () => void;
}) {
  const content = (
    <>
      <div className="text-3xl font-extrabold leading-none">{value}</div>
      <div className="mt-2 text-sm font-medium text-white/85">{label}</div>
    </>
  );

  if (!onClick) {
    return (
      <div className="rounded-2xl bg-gradient-to-b from-blue-600 to-blue-700 p-5 text-white shadow-sm ring-1 ring-blue-300/40">
        {content}
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-2xl bg-gradient-to-b from-blue-600 to-blue-700 p-5 text-left text-white shadow-sm ring-1 ring-blue-300/40 transition hover:brightness-105"
    >
      {content}
    </button>
  );
}

// Renders a single appointment row showing time, patient name, reason, room, and status.
function AppointmentRow({
  appt,
  onOpen,
}: {
  appt: Appointment;
  onOpen?: () => void;
}) {
  // Normalize stored room text so cards don't render duplicated "Room Room X".
  const normalizedRoom = (appt.room ?? "").trim().replace(/^room\s+/i, "");
  const roomLabel = normalizedRoom ? `Room ${normalizedRoom}` : "Room —";
  const time = `${new Date(appt.start_at).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  })} - ${new Date(appt.end_at).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  })}`;

  return (
    <div className="flex items-center justify-between gap-4 rounded-xl border border-slate-100 bg-white px-5 py-4 shadow-sm">
      <div className="flex min-w-0 items-start gap-4">
        <div className="w-24 shrink-0 text-sm font-semibold text-slate-700">
          {time}
        </div>

        <div className="min-w-0">
          <div className="truncate text-sm font-bold text-slate-900">
            {appt.patient_name}
          </div>
          <div className="mt-1 truncate text-xs text-slate-500">
            {appt.reason ?? "No reason"} • {roomLabel}
          </div>
        </div>

        <div className="shrink-0">
          <Badge status={appt.status} />
        </div>
      </div>

      <div className="flex shrink-0 items-center">
        <button
          type="button"
          onClick={onOpen}
          className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          aria-label="Open appointment"
        >
          Open
        </button>
      </div>
    </div>
  );
}

// Main dashboard page that loads and displays stats, upcoming appointments, and recent notifications.
export default function HomePage() {
  const router = useRouter();
  const [me, setMe] = useState<UserClaims | null>(null);
  const [patients, setPatients] = useState<Patient[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [appointmentTotal, setAppointmentTotal] = useState<number | null>(null);
  const [upcomingAppointmentTotal, setUpcomingAppointmentTotal] = useState<number | null>(
    null,
  );
  const [notifications, setNotifications] = useState<AppNotification[]>([]);

  useEffect(() => {
    // Fetches the current user, patients, appointments, and notifications from the API.
    async function load() {
      try {
        const meRes = await fetch(`${API_BASE}/api/me`, {
          credentials: "include",
        });
        if (!meRes.ok) {
          router.push("/login");
          return;
        }

        const meData = (await meRes.json()) as MeResponse;
        setMe(meData.user);

        const patientRes = await fetch(`${API_BASE}/api/patients`, {
          credentials: "include",
        });
        if (patientRes.ok) {
          const patientData = (await patientRes.json()) as {
            ok: boolean;
            patients: Patient[];
          };
          setPatients(patientData.patients ?? []);
        }

        const appointmentRes = await fetch(
          // Request the max page size so fallback counts do not under-report.
          `${API_BASE}/api/appointments?limit=100`,
          {
            credentials: "include",
          },
        );
        if (appointmentRes.ok) {
          const appointmentData = (await appointmentRes.json()) as {
            ok: boolean;
            appointments: Appointment[];
            total?: number;
            upcoming_total?: number;
          };
          setAppointments(appointmentData.appointments ?? []);
          setAppointmentTotal(
            Number.isFinite(appointmentData.total) ? Number(appointmentData.total) : null,
          );
          setUpcomingAppointmentTotal(
            Number.isFinite(appointmentData.upcoming_total)
              ? Number(appointmentData.upcoming_total)
              : null,
          );
        }

        if (meData.user.role !== "ADMIN") {
          const notificationRes = await fetch(
            `${API_BASE}/api/notifications?limit=3`,
            {
              credentials: "include",
            },
          );
          if (notificationRes.ok) {
            const notificationData = (await notificationRes.json()) as {
              ok: boolean;
              notifications: AppNotification[];
            };
            setNotifications(notificationData.notifications ?? []);
          }
        }
      } catch {
        router.push("/login");
      }
    }

    load();
  }, [router]);

  const isAdmin = me?.role === "ADMIN";
  const displayName =
    me?.first_name?.trim() ||
    me?.last_name?.trim() ||
    me?.email?.split("@")[0] ||
    "there";
  const upcomingAppointmentsCount =
    // Prefer backend aggregate count (covers full dataset), fallback to loaded page rows.
    upcomingAppointmentTotal ??
    appointments.filter(
      (appt) => appt.status === "UPCOMING" || appt.status === "COMING_SOON",
    ).length;
  // Keep dashboard total aligned with API aggregates; fallback is only a safety net.
  const totalAppointmentsCount = appointmentTotal ?? appointments.length;
  const upcomingAppointments = appointments.filter(
    (appt) => appt.status === "UPCOMING" || appt.status === "COMING_SOON",
  );

  // Navigates to the appointments page filtered to the appointment linked in a notification.
  function openRelatedAppointment(item: AppNotification) {
    if ((item.related_type ?? "").toLowerCase() !== "appointment" || !item.related_id) return;
    router.push(
      `/dashboard/appointments?appointmentId=${encodeURIComponent(item.related_id)}`,
    );
  }

  return (
    <div className="rounded-3xl bg-white p-6 shadow-xl ring-1 ring-black/5">
      <div>
        <h1 className="text-xl font-extrabold text-slate-900">Hi {displayName}</h1>
        <p className="mt-1 text-sm text-slate-500">
          {isAdmin
            ? "Admin overview of facility operations"
            : "Thanks for being here. You are helping keep today’s care on track."}
        </p>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-2">
        {isAdmin ? (
          <>
            <StatCard
              value={String(totalAppointmentsCount)}
              label="Total Appointments"
              onClick={() => router.push("/dashboard/appointments")}
            />
            <StatCard
              value={String(upcomingAppointmentsCount)}
              label="Upcoming Appointments"
              onClick={() => router.push("/dashboard/appointments")}
            />
          </>
        ) : (
          <>
            <StatCard
              value={String(patients.length)}
              label="My Patients"
              onClick={() => router.push("/dashboard/patients")}
            />
            <StatCard
              value={String(upcomingAppointmentsCount)}
              label="Upcoming Appointments"
              onClick={() => router.push("/dashboard/appointments")}
            />
          </>
        )}
      </div>

      <div className="mt-7">
        <div className="mb-3 text-sm font-extrabold text-slate-900">
          Upcoming Appointments
        </div>

        <div className="space-y-3">
          {upcomingAppointments.slice(0, 5).map((appt) => (
            <AppointmentRow
              key={appt.id}
              appt={appt}
              onOpen={() => router.push("/dashboard/appointments")}
            />
          ))}
          {upcomingAppointments.length === 0 && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600">
              No upcoming appointments yet.
            </div>
          )}
        </div>
      </div>

      {!isAdmin && (
        <div className="mt-7 grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="rounded-xl border border-slate-200 p-4 lg:col-span-2">
            <h2 className="text-sm font-extrabold text-slate-900">
              Recent Notifications
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Your latest in-app updates.
            </p>
            <div className="mt-3 space-y-2">
              {notifications.length === 0 && (
                <p className="text-sm text-slate-500">
                  No notifications yet.
                </p>
              )}
              {notifications.slice(0, 3).map((item) => (
                <div
                  key={item.id}
                  className={cn(
                    "rounded-lg px-3 py-2",
                    item.read_at ? "bg-slate-50" : "bg-blue-50/60",
                  )}
                >
                  <div className="text-sm font-semibold text-slate-900">
                    {item.title}
                  </div>
                  <div className="mt-1 text-xs text-slate-600">{item.body}</div>
                  <div className="mt-1 text-[11px] text-slate-500">
                    {new Date(item.created_at).toLocaleString()}
                  </div>
                  {(item.related_type ?? "").toLowerCase() === "appointment" && item.related_id && (
                    <button
                      type="button"
                      onClick={() => openRelatedAppointment(item)}
                      className="mt-2 rounded-md border border-blue-300 bg-blue-50 px-2 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-100"
                    >
                      Open appointment
                    </button>
                  )}
                </div>
              ))}
            </div>
            <div className="mt-3">
              <button
                type="button"
                onClick={() => router.push("/dashboard/notifications")}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                View all notifications
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
