"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";

const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:4000";
const NOTIFICATIONS_SYNC_EVENT = "beesafe:notifications-updated";

type AppNotification = {
  id: string;
  title: string;
  body: string;
  related_type: string | null;
  related_id: string | null;
  read_at: string | null;
  created_at: string;
};

function cn(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(" ");
}

export default function NotificationsPage() {
  const router = useRouter();
  const pageSize = 5;
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [unreadCount, setUnreadCount] = useState(0);
  const [showUnreadOnly, setShowUnreadOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [totalCount, setTotalCount] = useState(0);

  const loadNotifications = useCallback(async (nextPage: number) => {
    try {
      setLoading(true);
      setError(null);
      const offset = (nextPage - 1) * pageSize;
      const res = await fetch(
        `${API_BASE}/api/notifications?limit=${pageSize}&offset=${offset}`,
        {
          credentials: "include",
        },
      );
      if (!res.ok) {
        setError("Could not load notifications.");
        setNotifications([]);
        return;
      }
      const data = await res.json().catch(() => ({}));
      setNotifications((data?.notifications ?? []) as AppNotification[]);
      const nextUnreadCount = Number(data?.unread_count);
      const nextTotalCount = Number(data?.total_count);
      setUnreadCount(Number.isFinite(nextUnreadCount) ? nextUnreadCount : 0);
      setTotalCount(Number.isFinite(nextTotalCount) ? nextTotalCount : 0);
      setPage(nextPage);
    } catch {
      setError("Could not connect to the server.");
      setNotifications([]);
    } finally {
      setLoading(false);
    }
  }, [pageSize]);

  useEffect(() => {
    async function init() {
      const meRes = await fetch(`${API_BASE}/api/me`, {
        credentials: "include",
      }).catch(() => null);
      if (!meRes?.ok) {
        router.push("/login");
        return;
      }
      const meData = await meRes.json().catch(() => ({}));
      if (meData?.user?.role === "ADMIN") {
        router.push("/dashboard");
        return;
      }
      await loadNotifications(1);
    }

    void init();
  }, [router, loadNotifications]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    function onNotificationsUpdated() {
      void loadNotifications(page);
    }
    window.addEventListener(NOTIFICATIONS_SYNC_EVENT, onNotificationsUpdated);
    return () =>
      window.removeEventListener(
        NOTIFICATIONS_SYNC_EVENT,
        onNotificationsUpdated,
      );
  }, [loadNotifications, page]);

  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

  const visibleNotifications = useMemo(
    () =>
      showUnreadOnly
        ? notifications.filter((item) => !item.read_at)
        : notifications,
    [notifications, showUnreadOnly],
  );

  async function markNotificationRead(id: string) {
    const target = notifications.find((item) => item.id === id);
    if (!target || target.read_at) return;

    // Optimistic local update avoids UI lag while PATCH request is in flight.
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

    await loadNotifications(page);
  }

  async function markAllRead() {
    if (unreadCount === 0) return;

    // Keep list state responsive; reload current page if server update fails.
    const optimisticReadAt = new Date().toISOString();
    setNotifications((prev) =>
      prev.map((item) => ({ ...item, read_at: item.read_at ?? optimisticReadAt })),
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

    await loadNotifications(page);
  }

  function openRelatedAppointment(item: AppNotification) {
    if ((item.related_type ?? "").toLowerCase() !== "appointment" || !item.related_id) return;
    router.push(
      `/dashboard/appointments?appointmentId=${encodeURIComponent(item.related_id)}`,
    );
  }

  return (
    <div className="rounded-3xl bg-white p-6 shadow-xl ring-1 ring-black/5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900">All Notifications</h1>
          <p className="mt-1 text-sm text-slate-500">
            Full notification history for your account.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowUnreadOnly(false)}
            className={cn(
              "rounded-lg px-3 py-2 text-sm font-semibold",
              !showUnreadOnly
                ? "bg-blue-700 text-white"
                : "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50",
            )}
          >
            All
          </button>
          <button
            type="button"
            onClick={() => setShowUnreadOnly(true)}
            className={cn(
              "rounded-lg px-3 py-2 text-sm font-semibold",
              showUnreadOnly
                ? "bg-blue-700 text-white"
                : "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50",
            )}
          >
            Unread ({unreadCount})
          </button>
          <button
            type="button"
            onClick={markAllRead}
            disabled={unreadCount === 0}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:text-slate-400"
          >
            Mark all read
          </button>
        </div>
      </div>

      {error && <p className="mt-4 text-sm font-medium text-red-600">{error}</p>}

      <div className="mt-6 space-y-3">
        {loading ? (
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600">
            Loading notifications...
          </div>
        ) : visibleNotifications.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600">
            No notifications found.
          </div>
        ) : (
          visibleNotifications.map((item) => (
            <div
              key={item.id}
              className={cn(
                "w-full rounded-xl border px-4 py-4 text-left",
                item.read_at
                  ? "border-slate-200 bg-white"
                  : "border-blue-200 bg-blue-50/40",
              )}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-base font-bold text-slate-900">{item.title}</div>
                  <div className="mt-1 text-sm text-slate-700">{item.body}</div>
                </div>
                {!item.read_at && (
                  <span className="shrink-0 rounded-full bg-blue-700 px-2 py-1 text-xs font-semibold text-white">
                    New
                  </span>
                )}
              </div>
              <div className="mt-3 text-xs text-slate-500">
                {new Date(item.created_at).toLocaleString()}
              </div>
              <div className="mt-3 flex items-center gap-2">
                {!item.read_at && (
                  <button
                    type="button"
                    onClick={() => markNotificationRead(item.id)}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Mark as read
                  </button>
                )}
                {(item.related_type ?? "").toLowerCase() === "appointment" && item.related_id && (
                  <button
                    type="button"
                    onClick={() => openRelatedAppointment(item)}
                    className="rounded-lg border border-blue-300 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-100"
                  >
                    Open appointment
                  </button>
                )}
              </div>
            </div>
          ))
        )}
      </div>
      <div className="mt-5 flex items-center justify-between border-t border-slate-200 pt-4">
        <div className="text-sm text-slate-600">
          Page {page} of {totalPages}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => loadNotifications(page - 1)}
            disabled={page <= 1 || loading}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:text-slate-400"
          >
            Previous
          </button>
          <button
            type="button"
            onClick={() => loadNotifications(page + 1)}
            disabled={page >= totalPages || loading}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:text-slate-400"
          >
            Next
          </button>
        </div>
      </div>
    </div>
  );
}
