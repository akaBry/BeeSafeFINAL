"use client";

import {
  LayoutDashboard,
  Calendar,
  CalendarDays,
  Users,
  HeartHandshake,
  BarChart3,
  Bell,
  ChevronDown,
  Bot,
} from "lucide-react";
import Link from "next/link";
import { useRouter, usePathname } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

type UserClaims = {
  sub: string;
  role: "ADMIN" | "NURSE" | "CAREGIVER";
  facility_id: string;
  email: string;
  first_name?: string | null;
  last_name?: string | null;
  phone_e164?: string | null;
};

type MeResponse = {
  ok: boolean;
  user: UserClaims;
  facility_name?: string | null;
};

type NavItem = {
  label: string;
  icon: React.ReactNode;
  path: string;
  active?: boolean;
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
const NOTIFICATIONS_SYNC_EVENT = "beesafe:notifications-updated";
const PROFILE_SYNC_EVENT = "beesafe:profile-updated";

function cn(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(" ");
}

function isActivePath(currentPath: string, itemPath: string) {
  if (itemPath === "/dashboard") return currentPath === itemPath;
  return currentPath === itemPath || currentPath.startsWith(`${itemPath}/`);
}

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const menuRef = useRef<HTMLDivElement | null>(null);
  const notificationsRef = useRef<HTMLDivElement | null>(null);
  const [me, setMe] = useState<UserClaims | null>(null);
  const [facilityName, setFacilityName] = useState<string>("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notificationsLoading, setNotificationsLoading] = useState(false);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);

  const refreshMe = useCallback(async () => {
    const meRes = await fetch(`${API_BASE}/api/me`, {
      credentials: "include",
    });
    if (!meRes.ok) {
      router.push("/login");
      return;
    }

    const meData = (await meRes.json()) as MeResponse;
    setMe(meData.user);
    setFacilityName(meData.facility_name ?? "");
  }, [router]);

  const refreshNotifications = useCallback(async () => {
    if (!me?.sub || me.role === "ADMIN") return;
    try {
      setNotificationsLoading(true);
      const res = await fetch(`${API_BASE}/api/notifications?limit=15`, {
        credentials: "include",
      });
      if (!res.ok) return;
      const data = await res.json().catch(() => ({}));
      setNotifications((data?.notifications ?? []) as AppNotification[]);
      setUnreadCount(
        Number.isFinite(data?.unread_count) ? Number(data.unread_count) : 0,
      );
    } finally {
      setNotificationsLoading(false);
    }
  }, [me?.sub, me?.role]);

  useEffect(() => {
    async function load() {
      try {
        await refreshMe();
      } catch {
        router.push("/login");
      }
    }

    load();
  }, [router, refreshMe]);

  useEffect(() => {
    if (!me?.sub || me.role === "ADMIN") return;
    void refreshNotifications();
    const interval = setInterval(refreshNotifications, 30000);
    return () => clearInterval(interval);
  }, [me?.sub, me?.role, refreshNotifications]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    function onNotificationsUpdated() {
      void refreshNotifications();
    }
    window.addEventListener(NOTIFICATIONS_SYNC_EVENT, onNotificationsUpdated);
    return () =>
      window.removeEventListener(
        NOTIFICATIONS_SYNC_EVENT,
        onNotificationsUpdated,
      );
  }, [refreshNotifications]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    function onProfileUpdated() {
      void refreshMe();
    }
    window.addEventListener(PROFILE_SYNC_EVENT, onProfileUpdated);
    return () => window.removeEventListener(PROFILE_SYNC_EVENT, onProfileUpdated);
  }, [refreshMe]);

  useEffect(() => {
    function onClickOutside(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
      if (
        notificationsRef.current &&
        !notificationsRef.current.contains(e.target as Node)
      ) {
        setNotificationsOpen(false);
      }
    }

    if (menuOpen || notificationsOpen) {
      document.addEventListener("mousedown", onClickOutside);
    }
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, [menuOpen, notificationsOpen]);

  async function markNotificationRead(id: string) {
    const target = notifications.find((item) => item.id === id);
    if (!target || target.read_at) return;

    // Optimistic update keeps the bell count responsive; failed writes are reconciled below.
    const optimisticReadAt = new Date().toISOString();
    setNotifications((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, read_at: optimisticReadAt } : item,
      ),
    );
    setUnreadCount((prev) => Math.max(0, prev - 1));
    const res = await fetch(`${API_BASE}/api/notifications/${id}/read`, {
      method: "PATCH",
      credentials: "include",
    }).catch(() => null);

    if (res?.ok) {
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event(NOTIFICATIONS_SYNC_EVENT));
      }
      return;
    }

    await refreshNotifications();
  }

  function openRelatedAppointment(item: AppNotification) {
    if ((item.related_type ?? "").toLowerCase() !== "appointment" || !item.related_id) return;
    setNotificationsOpen(false);
    router.push(
      `/dashboard/appointments?appointmentId=${encodeURIComponent(item.related_id)}`,
    );
  }

  async function markAllNotificationsRead() {
    if (unreadCount === 0) return;
    // Apply local read state first, then refresh from server if persistence fails.
    const optimisticReadAt = new Date().toISOString();
    setNotifications((prev) =>
      prev.map((item) => ({
        ...item,
        read_at: item.read_at ?? optimisticReadAt,
      })),
    );
    setUnreadCount(0);
    const res = await fetch(`${API_BASE}/api/notifications/read-all`, {
      method: "PATCH",
      credentials: "include",
    }).catch(() => null);

    if (res?.ok) {
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event(NOTIFICATIONS_SYNC_EVENT));
      }
      return;
    }

    await refreshNotifications();
  }

  async function logout() {
    await fetch(`${API_BASE}/api/auth/logout`, {
      method: "POST",
      credentials: "include",
    }).catch(() => null);
    router.push("/login");
  }

  const navItems: NavItem[] = useMemo(() => {
    if (me?.role === "ADMIN") {
      return [
        {
          label: "Dashboard",
          icon: <LayoutDashboard className="h-4 w-4" />,
          path: "/dashboard",
          active: isActivePath(pathname, "/dashboard"),
        },
        {
          label: "Caregivers",
          icon: <HeartHandshake className="h-4 w-4" />,
          path: "/dashboard/caregivers",
          active: isActivePath(pathname, "/dashboard/caregivers"),
        },
        {
          label: "Patients",
          icon: <Users className="h-4 w-4" />,
          path: "/dashboard/patients",
          active: isActivePath(pathname, "/dashboard/patients"),
        },
        {
          label: "Appointments",
          icon: <CalendarDays className="h-4 w-4" />,
          path: "/dashboard/appointments",
          active: isActivePath(pathname, "/dashboard/appointments"),
        },
        {
          label: "Analytics",
          icon: <BarChart3 className="h-4 w-4" />,
          path: "/dashboard/reports",
          active: isActivePath(pathname, "/dashboard/reports"),
        },
        {
          label: "Assistant",
          icon: <Bot className="h-4 w-4" />,
          path: "/dashboard/ai_assistant",
          active: isActivePath(pathname, "/dashboard/ai_assistant"),
        },
      ];
    }

    return [
      {
        label: "Dashboard",
        icon: <LayoutDashboard className="h-4 w-4" />,
        path: "/dashboard",
        active: isActivePath(pathname, "/dashboard"),
      },
      {
        label: "Patients",
        icon: <Users className="h-4 w-4" />,
        path: "/dashboard/patients",
        active: isActivePath(pathname, "/dashboard/patients"),
      },
      {
        label: "Appointments",
        icon: <CalendarDays className="h-4 w-4" />,
        path: "/dashboard/appointments",
        active: isActivePath(pathname, "/dashboard/appointments"),
      },
      {
        label: "Calendar",
        icon: <Calendar className="h-4 w-4" />,
        path: "/dashboard/calendar",
        active: isActivePath(pathname, "/dashboard/calendar"),
      },
      {
        label: "Notifications",
        icon: <Bell className="h-4 w-4" />,
        path: "/dashboard/notifications",
        active: isActivePath(pathname, "/dashboard/notifications"),
      },
      {
        label: "Assistant",
        icon: <Bot className="h-4 w-4" />,
        path: "/dashboard/ai_assistant",
        active: isActivePath(pathname, "/dashboard/ai_assistant"),
      },
    ];
  }, [me?.role, pathname]);

  const isAdmin = me?.role === "ADMIN";
  const displayName =
    [me?.first_name?.trim(), me?.last_name?.trim()].filter(Boolean).join(" ") ||
    me?.email?.split("@")[0] ||
    "Signed in user";
  const initials = (() => {
    const first = me?.first_name?.trim()?.[0] ?? "";
    const last = me?.last_name?.trim()?.[0] ?? "";
    const combined = `${first}${last}`.toUpperCase();
    if (combined) return combined;
    const emailPrefix = me?.email?.split("@")[0]?.trim() ?? "";
    return emailPrefix.slice(0, 2).toUpperCase() || "SU";
  })();
  const needsPhoneSetup =
    (me?.role === "NURSE" || me?.role === "CAREGIVER") && !me?.phone_e164;

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 via-white to-blue-100">
      <header className="mx-auto flex w-full max-w-[calc(72rem+50px)] items-center justify-between px-6 py-4">
        <div className="flex items-center gap-3">
          <div className="grid h-11 w-11 place-items-center rounded-2xl bg-blue-100 ring-1 ring-blue-200">
            <span className="text-base font-extrabold text-blue-700">B</span>
          </div>
          <div className="leading-tight">
            <div className="text-lg font-extrabold text-blue-900">BeeSafe</div>
            <div className="text-sm text-blue-700">
              Care Coordination{facilityName ? ` • ${facilityName}` : ""}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {!isAdmin && (
            <div ref={notificationsRef} className="relative">
              <button
                type="button"
                onClick={() => setNotificationsOpen((v) => !v)}
                className="relative inline-flex h-10 w-10 items-center justify-center rounded-xl bg-white text-blue-700 ring-1 ring-blue-200 hover:bg-blue-50"
                aria-label="Notifications"
                aria-expanded={notificationsOpen}
              >
                <Bell className="h-5 w-5" />
                {unreadCount > 0 && (
                  <span className="absolute -right-1 -top-1 min-w-[18px] rounded-full bg-rose-600 px-1.5 py-0.5 text-center text-[10px] font-bold leading-none text-white">
                    {unreadCount > 9 ? "9+" : unreadCount}
                  </span>
                )}
              </button>

              {notificationsOpen && (
                <div className="absolute right-0 z-20 mt-2 w-96 max-w-[85vw] rounded-xl border border-slate-200 bg-white p-2 shadow-xl">
                  <div className="mb-1 flex items-center justify-between px-2 py-1">
                    <div className="text-sm font-bold text-slate-900">
                      Notifications
                    </div>
                    <button
                      type="button"
                      onClick={markAllNotificationsRead}
                      className="text-xs font-semibold text-blue-700 hover:text-blue-800 disabled:cursor-not-allowed disabled:text-slate-400"
                      disabled={unreadCount === 0}
                    >
                      Mark all read
                    </button>
                  </div>
                  <div className="max-h-80 overflow-y-auto">
                    {notificationsLoading && notifications.length === 0 ? (
                      <div className="px-2 py-3 text-sm text-slate-500">
                        Loading...
                      </div>
                    ) : notifications.length === 0 ? (
                      <div className="px-2 py-3 text-sm text-slate-500">
                        No notifications yet.
                      </div>
                    ) : (
                      <div className="space-y-1">
                        {notifications.map((item) => (
                          <div
                            key={item.id}
                            className={cn(
                              "w-full rounded-lg px-2 py-2",
                              item.read_at ? "bg-white" : "bg-blue-50",
                            )}
                          >
                            <div className="text-sm font-semibold text-slate-900">
                              {item.title}
                            </div>
                            <div className="mt-0.5 text-xs text-slate-600">
                              {item.body}
                            </div>
                            <div className="mt-1 text-[11px] text-slate-500">
                              {new Date(item.created_at).toLocaleString()}
                            </div>
                            <div className="mt-2 flex items-center gap-2">
                              {!item.read_at && (
                                <button
                                  type="button"
                                  onClick={() => markNotificationRead(item.id)}
                                  className="rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                                >
                                  Mark read
                                </button>
                              )}
                              {(item.related_type ?? "").toLowerCase() === "appointment" && item.related_id && (
                                <button
                                  type="button"
                                  onClick={() => openRelatedAppointment(item)}
                                  className="rounded-md border border-blue-300 bg-blue-50 px-2 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-100"
                                >
                                  Open appointment
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="mt-2 border-t border-slate-200 pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        setNotificationsOpen(false);
                        router.push("/dashboard/notifications");
                      }}
                      className="w-full rounded-lg px-2 py-2 text-left text-sm font-semibold text-blue-700 hover:bg-blue-50"
                    >
                      View all notifications
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          <div ref={menuRef} className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              className="flex items-center gap-3 rounded-2xl bg-white px-4 py-2.5 ring-1 ring-blue-200 hover:bg-blue-50"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
            >
              <div className="grid h-11 w-11 place-items-center rounded-xl bg-blue-100 text-blue-700 ring-1 ring-blue-200">
                <span className="text-sm font-bold">{initials}</span>
              </div>
              <div className="hidden sm:block leading-tight text-left">
                <div className="text-sm font-bold text-blue-900">
                  {displayName}
                </div>
                <div className="text-xs text-blue-600">
                  {isAdmin ? "Administrator" : "Assigned Care Staff"}
                </div>
              </div>
              <ChevronDown className="h-4 w-4 text-blue-500" />
            </button>

            {menuOpen && (
              <div
                role="menu"
                className="absolute right-0 z-20 mt-2 w-52 rounded-xl border border-slate-200 bg-white p-2 shadow-xl"
              >
                <div className="px-2 py-1.5 text-xs text-slate-500">
                  {me?.email ?? "Signed in user"}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    router.push("/dashboard");
                  }}
                  className="w-full rounded-lg px-3 py-2 text-left text-sm font-medium text-slate-700 hover:bg-slate-100"
                  role="menuitem"
                >
                  Dashboard
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    router.push("/dashboard/settings");
                  }}
                  className="w-full rounded-lg px-3 py-2 text-left text-sm font-medium text-slate-700 hover:bg-slate-100"
                  role="menuitem"
                >
                  Settings
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    router.push("/change-password");
                  }}
                  className="w-full rounded-lg px-3 py-2 text-left text-sm font-medium text-slate-700 hover:bg-slate-100"
                  role="menuitem"
                >
                  Change password
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    logout();
                  }}
                  className="w-full rounded-lg px-3 py-2 text-left text-sm font-medium text-rose-600 hover:bg-rose-50"
                  role="menuitem"
                >
                  Log out
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[calc(72rem+50px)] px-6 pb-10">
        {needsPhoneSetup && (
          <div className="mb-4 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-800">
            Your account setup is incomplete. Add your phone number in{" "}
            <Link
              href="/dashboard/settings"
              className="font-semibold underline underline-offset-2"
            >
              Settings
            </Link>{" "}
            to enable appointment texts.
          </div>
        )}
        <div className="grid grid-cols-12 gap-6">
          <aside className="col-span-12 md:col-span-3">
            <div className="rounded-2xl bg-white p-4 ring-1 ring-blue-200 shadow-sm">
              <div className="space-y-1">
                {navItems.map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => router.push(item.path)}
                    className={cn(
                      "flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm font-semibold transition",
                      item.active
                        ? "bg-blue-100 text-blue-800 shadow-sm"
                        : "text-blue-700 hover:bg-blue-50",
                    )}
                  >
                    <span
                      className={cn(
                        "grid h-8 w-8 place-items-center rounded-lg",
                        item.active ? "bg-white" : "bg-blue-50",
                      )}
                    >
                      <span
                        className={cn(
                          item.active ? "text-blue-700" : "text-blue-500",
                        )}
                      >
                        {item.icon}
                      </span>
                    </span>
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          </aside>

          <section className="col-span-12 md:col-span-9">{children}</section>
        </div>
      </main>
    </div>
  );
}
