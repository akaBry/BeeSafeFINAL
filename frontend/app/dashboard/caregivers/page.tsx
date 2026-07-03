"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";

type Caregiver = {
  id: string;
  full_name: string;
  email: string;
  role: "NURSE" | "CAREGIVER";
  status: "ACTIVE" | "INVITED";
  created_at: string;
};

type CaregiversResponse = {
  ok: boolean;
  caregivers: Caregiver[];
};

const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:4000";

type SortOption = "name-asc" | "name-desc" | "created-desc" | "created-asc";
const PAGE_SIZE = 10;

// Formats a date string into a readable date, or "-" if invalid.
function formatDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleDateString();
}

// Caregivers page with invite, edit, delete, search, filter, sort, and pagination.
export default function Caregivers() {
  const router = useRouter();
  const [caregivers, setCaregivers] = useState<Caregiver[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pageNotice, setPageNotice] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);
  const [inviteFirstName, setInviteFirstName] = useState("");
  const [inviteLastName, setInviteLastName] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<"NURSE" | "CAREGIVER">(
    "CAREGIVER",
  );
  const [inviteLoading, setInviteLoading] = useState(false);
  const [showAddModal, setShowAddModal] = useState(false);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<"ALL" | "NURSE" | "CAREGIVER">(
    "ALL",
  );
  const [statusFilter, setStatusFilter] = useState<
    "ALL" | "ACTIVE" | "INVITED"
  >("ALL");
  const [sortBy, setSortBy] = useState<SortOption>("created-desc");
  const [currentPage, setCurrentPage] = useState(1);
  const [deleteTarget, setDeleteTarget] = useState<Caregiver | null>(null);
  const [editTarget, setEditTarget] = useState<Caregiver | null>(null);
  const [editFirstName, setEditFirstName] = useState("");
  const [editLastName, setEditLastName] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editLoading, setEditLoading] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [editSuccess, setEditSuccess] = useState<string | null>(null);
  const [assignedPatients, setAssignedPatients] = useState<{ id: string; full_name: string }[]>([]);
  const [transferToId, setTransferToId] = useState("");
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    if (!pageNotice || pageNotice.type !== "success") return;
    const t = window.setTimeout(() => setPageNotice(null), 10000);
    return () => window.clearTimeout(t);
  }, [pageNotice]);

  // Loads the list of caregivers from the API.
  async function loadCaregivers() {
    try {
      setLoading(true);
      setError(null);

      const res = await fetch(`${API_BASE}/api/caregivers`, {
        credentials: "include",
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data?.error ?? "Failed to load caregivers.");
        setCaregivers([]);
        return;
      }

      const data = (await res.json()) as CaregiversResponse;
      setCaregivers(data.caregivers ?? []);
    } catch {
      setError("Could not connect to the server.");
      setCaregivers([]);
    } finally {
      setLoading(false);
    }
  }

  // Validates and sends the invite form to add a new caregiver.
  async function submitInvitation(e: React.FormEvent) {
    e.preventDefault();
    setPageNotice(null);

    if (!inviteFirstName.trim()) {
      setPageNotice({ type: "error", message: "First name is required." });
      return;
    }
    if (!inviteLastName.trim()) {
      setPageNotice({ type: "error", message: "Last name is required." });
      return;
    }
    if (!inviteEmail.trim()) {
      setPageNotice({ type: "error", message: "Email is required." });
      return;
    }

    try {
      setInviteLoading(true);
      const res = await fetch(`${API_BASE}/api/caregivers/invitations`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          firstName: inviteFirstName.trim(),
          lastName: inviteLastName.trim(),
          email: inviteEmail.trim(),
          role: inviteRole,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setPageNotice({
          type: "error",
          message: data?.error ?? "Could not add caregiver.",
        });
        return;
      }

      setInviteFirstName("");
      setInviteLastName("");
      setInviteEmail("");
      setInviteRole("CAREGIVER");
      setShowAddModal(false);
      setPageNotice({
        type: "success",
        message: "Invitation saved. They can now register with this email.",
      });
      await loadCaregivers();
    } catch {
      setPageNotice({
        type: "error",
        message: "Could not connect to the server.",
      });
    } finally {
      setInviteLoading(false);
    }
  }

  useEffect(() => {
    loadCaregivers();
  }, []);

  useEffect(() => {
    setCurrentPage(1);
  }, [search, roleFilter, statusFilter, sortBy]);

  // Opens the delete modal and loads the caregiver's patients.
  async function openDeleteModal(caregiver: Caregiver) {
    setDeleteTarget(caregiver);
    setDeleteError(null);
    // Quick reset so stale transfer picks from an older modal session never leak through.
    setTransferToId("");
    if (caregiver.status === "ACTIVE") {
      try {
        const res = await fetch(
          `${API_BASE}/api/caregivers/${encodeURIComponent(caregiver.id)}/patients`,
          { credentials: "include" },
        );
        const data = await res.json().catch(() => ({}));
        setAssignedPatients(data?.patients ?? []);
      } catch {
        setAssignedPatients([]);
      }
    } else {
      setAssignedPatients([]);
    }
  }

  // Closes the delete modal and clears related state.
  function closeDeleteModal() {
    // Keep this cleanup centralized so every close path leaves the modal state fresh.
    setDeleteTarget(null);
    setAssignedPatients([]);
    setTransferToId("");
    setDeleteError(null);
  }

  // Deletes the selected caregiver with no patient transfer.
  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleteError(null);
    setDeleteLoading(true);
    setPageNotice(null);
    try {
      const res = await fetch(
        `${API_BASE}/api/caregivers/${encodeURIComponent(deleteTarget.id)}`,
        { method: "DELETE", credentials: "include" },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setDeleteError(data?.error ?? "Failed to delete.");
        setPageNotice({
          type: "error",
          message: data?.error ?? "Failed to delete.",
        });
        return;
      }
      setPageNotice({
        type: "success",
        message:
          typeof data?.message === "string"
            ? data.message
            : "Caregiver removed.",
      });
      closeDeleteModal();
      await loadCaregivers();
    } catch {
      setDeleteError("Could not connect to the server.");
      setPageNotice({
        type: "error",
        message: "Could not connect to the server.",
      });
    } finally {
      setDeleteLoading(false);
    }
  }

  // Closes the edit modal and clears related state.
  function closeEditModal() {
    setEditTarget(null);
    setEditFirstName("");
    setEditLastName("");
    setEditEmail("");
    setEditError(null);
    setEditLoading(false);
  }

  // Validates and saves edits to a caregiver's details.
  async function submitEdit(e?: React.FormEvent) {
    if (e) e.preventDefault();
    if (!editTarget) return;
    setEditError(null);
    setEditSuccess(null);
    if (!editFirstName.trim()) {
      setEditError("First name is required.");
      return;
    }
    if (!editLastName.trim()) {
      setEditError("Last name is required.");
      return;
    }
    if (!editEmail.trim()) {
      setEditError("Email is required.");
      return;
    }
    try {
      setEditLoading(true);
      const res = await fetch(`${API_BASE}/api/caregivers/${encodeURIComponent(editTarget.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ firstName: editFirstName.trim(), lastName: editLastName.trim(), email: editEmail.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setEditError(data?.error ?? "Failed to update caregiver.");
        setEditLoading(false);
        return;
      }
      if (data?.email_sent) {
        setEditSuccess("Caregiver updated and invitation email resent.");
      } else {
        setEditSuccess("Caregiver updated.");
      }
      await loadCaregivers();
      closeEditModal();
    } catch {
      setEditError("Could not connect to the server.");
    } finally {
      setEditLoading(false);
    }
  }

  // Moves a caregiver's patients to another staff member, then deletes the caregiver.
  async function transferAndDelete() {
    if (!deleteTarget || !transferToId.trim()) {
      setDeleteError("Please select a staff member to transfer patients to.");
      return;
    }
    setDeleteError(null);
    setDeleteLoading(true);
    setPageNotice(null);
    try {
      const transferRes = await fetch(
        `${API_BASE}/api/caregivers/${encodeURIComponent(deleteTarget.id)}/transfer-patients`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ targetStaffAccountId: transferToId.trim() }),
        },
      );
      const transferData = await transferRes.json().catch(() => ({}));
      if (!transferRes.ok) {
        setDeleteError(transferData?.error ?? "Failed to transfer patients.");
        setPageNotice({
          type: "error",
          message: transferData?.error ?? "Failed to transfer patients.",
        });
        setDeleteLoading(false);
        return;
      }
      const deleteRes = await fetch(
        `${API_BASE}/api/caregivers/${encodeURIComponent(deleteTarget.id)}`,
        { method: "DELETE", credentials: "include" },
      );
      const deleteData = await deleteRes.json().catch(() => ({}));
      if (!deleteRes.ok) {
        setDeleteError(deleteData?.error ?? "Patients transferred but delete failed.");
        setPageNotice({
          type: "error",
          message:
            deleteData?.error ?? "Patients transferred but delete failed.",
        });
        setDeleteLoading(false);
        return;
      }
      setPageNotice({
        type: "success",
        message:
          typeof deleteData?.message === "string"
            ? deleteData.message
            : "Caregiver removed.",
      });
      closeDeleteModal();
      await loadCaregivers();
    } catch {
      setDeleteError("Could not connect to the server.");
      setPageNotice({
        type: "error",
        message: "Could not connect to the server.",
      });
    } finally {
      setDeleteLoading(false);
    }
  }

  const filteredCaregivers = useMemo(() => {
    const query = search.trim().toLowerCase();

    let list = caregivers.filter((caregiver) => {
      const matchesSearch =
        !query ||
        caregiver.full_name.toLowerCase().includes(query) ||
        caregiver.email.toLowerCase().includes(query);
      const matchesRole = roleFilter === "ALL" || caregiver.role === roleFilter;
      const matchesStatus =
        statusFilter === "ALL" || caregiver.status === statusFilter;

      return matchesSearch && matchesRole && matchesStatus;
    });

    list = [...list].sort((a, b) => {
      if (sortBy === "name-asc") {
        return a.full_name.localeCompare(b.full_name);
      }
      if (sortBy === "name-desc") {
        return b.full_name.localeCompare(a.full_name);
      }
      if (sortBy === "created-asc") {
        return (
          new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
        );
      }

      return (
        new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      );
    });

    return list;
  }, [caregivers, roleFilter, search, sortBy, statusFilter]);

  const totalPages = Math.max(
    1,
    Math.ceil(filteredCaregivers.length / PAGE_SIZE),
  );

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  const paginatedCaregivers = useMemo(() => {
    const start = (currentPage - 1) * PAGE_SIZE;
    return filteredCaregivers.slice(start, start + PAGE_SIZE);
  }, [currentPage, filteredCaregivers]);

  const pageStart = filteredCaregivers.length
    ? (currentPage - 1) * PAGE_SIZE + 1
    : 0;
  const pageEnd = Math.min(currentPage * PAGE_SIZE, filteredCaregivers.length);
  const pageNumbers = useMemo(
    () => Array.from({ length: totalPages }, (_, idx) => idx + 1),
    [totalPages],
  );

  return (
    <div className="rounded-3xl bg-white p-6 shadow-xl ring-1 ring-black/5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900">Caregivers</h1>
          <p className="mt-1 text-sm text-slate-500">
            View all caregivers with search, sort, and filters.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setPageNotice(null);
            setShowAddModal(true);
          }}
          className="rounded-lg bg-blue-700 px-3 py-2 text-sm font-semibold text-white transition hover:bg-blue-800"
        >
          Add Caregiver
        </button>
      </div>

      {pageNotice && (
        <div
          className={
            pageNotice.type === "success"
              ? "mt-4 flex items-start gap-3 rounded-xl border-2 border-emerald-300 bg-emerald-50 px-4 py-3 shadow-sm"
              : "mt-4 flex items-start gap-3 rounded-xl border-2 border-rose-300 bg-rose-50 px-4 py-3 shadow-sm"
          }
          role="alert"
          aria-live="polite"
        >
          <span
            className={
              pageNotice.type === "success"
                ? "mt-0.5 text-lg leading-none text-emerald-700"
                : "mt-0.5 text-lg leading-none text-rose-700"
            }
            aria-hidden
          >
            {pageNotice.type === "success" ? "✓" : "!"}
          </span>
          <p
            className={
              pageNotice.type === "success"
                ? "min-w-0 flex-1 text-sm font-semibold text-emerald-950"
                : "min-w-0 flex-1 text-sm font-semibold text-rose-950"
            }
          >
            {pageNotice.message}
          </p>
          <button
            type="button"
            onClick={() => setPageNotice(null)}
            className={
              pageNotice.type === "success"
                ? "shrink-0 rounded-lg px-2 py-1 text-xs font-bold text-emerald-800 underline-offset-2 hover:underline"
                : "shrink-0 rounded-lg px-2 py-1 text-xs font-bold text-rose-800 underline-offset-2 hover:underline"
            }
          >
            Dismiss
          </button>
        </div>
      )}

      {editSuccess && (
        <p className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-800">
          {editSuccess}
        </p>
      )}

      {showAddModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-700/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-caregiver-modal-title"
        >
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl ring-1 ring-black/10">
            <div className="mb-4 flex items-center justify-between">
              <h2
                id="add-caregiver-modal-title"
                className="text-base font-extrabold text-slate-900"
              >
                Add Caregiver
              </h2>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="rounded-md px-2 py-1 text-sm text-slate-600 hover:bg-slate-100"
              >
                Close
              </button>
            </div>

            <form onSubmit={submitInvitation} className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  First name
                </label>
                <input
                  value={inviteFirstName}
                  onChange={(e) => setInviteFirstName(e.target.value)}
                  placeholder="First name"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none transition focus:border-blue-600 focus:ring-2 focus:ring-blue-200"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Last name
                </label>
                <input
                  value={inviteLastName}
                  onChange={(e) => setInviteLastName(e.target.value)}
                  placeholder="Last name"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none transition focus:border-blue-600 focus:ring-2 focus:ring-blue-200"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Work email
                </label>
                <input
                  type="email"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="Work email"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none transition focus:border-blue-600 focus:ring-2 focus:ring-blue-200"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Role
                </label>
                <select
                  value={inviteRole}
                  onChange={(e) =>
                    setInviteRole(e.target.value as "NURSE" | "CAREGIVER")
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition focus:border-blue-600 focus:ring-2 focus:ring-blue-200"
                >
                  <option value="CAREGIVER">Caregiver</option>
                  <option value="NURSE">Nurse</option>
                </select>
              </div>

              <div className="mt-4 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  disabled={inviteLoading}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={inviteLoading}
                  className="rounded-lg bg-blue-700 px-3 py-2 text-sm font-semibold text-white transition hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-70"
                >
                  {inviteLoading ? "Saving..." : "Add Caregiver"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <div className="mt-6 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search name or email"
          className="rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 outline-none ring-0 placeholder:text-slate-400 focus:border-slate-300"
        />

        <select
          value={roleFilter}
          onChange={(e) =>
            setRoleFilter(e.target.value as "ALL" | "NURSE" | "CAREGIVER")
          }
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-slate-300"
        >
          <option value="ALL">All Roles</option>
          <option value="NURSE">Nurse</option>
          <option value="CAREGIVER">Caregiver</option>
        </select>

        <select
          value={statusFilter}
          onChange={(e) =>
            setStatusFilter(e.target.value as "ALL" | "ACTIVE" | "INVITED")
          }
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-slate-300"
        >
          <option value="ALL">All Statuses</option>
          <option value="ACTIVE">Active</option>
          <option value="INVITED">Invited</option>
        </select>

        <select
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as SortOption)}
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-slate-300"
        >
          <option value="created-desc">Newest First</option>
          <option value="created-asc">Oldest First</option>
          <option value="name-asc">Name A-Z</option>
          <option value="name-desc">Name Z-A</option>
        </select>
      </div>

      <div className="mt-4 text-xs font-semibold text-slate-500">
        Showing {pageStart}-{pageEnd} of {filteredCaregivers.length} filtered (
        {caregivers.length} total)
      </div>

      <div className="mt-3 overflow-hidden rounded-2xl border border-slate-200">
        <div className="grid grid-cols-12 bg-slate-50 px-3 py-2 text-xs font-bold uppercase tracking-wide text-slate-600">
          <div className="col-span-2">Name</div>
          <div className="col-span-4">Email</div>
          <div className="col-span-2">Role</div>
          <div className="col-span-1">Status</div>
          <div className="col-span-1">Added</div>
          <div className="col-span-2">Actions</div>
        </div>

        {loading ? (
          <div className="px-4 py-6 text-sm text-slate-600">
            Loading caregivers...
          </div>
        ) : error ? (
          <div className="px-4 py-6 text-sm text-rose-600">{error}</div>
        ) : filteredCaregivers.length === 0 ? (
          <div className="px-4 py-6 text-sm text-slate-600">
            No caregivers match your search/filter selection.
          </div>
        ) : (
          paginatedCaregivers.map((caregiver) => (
            <div
              key={`${caregiver.status}-${caregiver.id}`}
              className="grid grid-cols-12 items-center border-t border-slate-100 px-3 py-2 text-sm"
            >
              <button
                type="button"
                onClick={() =>
                  router.push(
                    `/dashboard/profile/${encodeURIComponent(caregiver.full_name)}?id=${encodeURIComponent(caregiver.id)}`,
                  )
                }
                className="col-span-2 cursor-pointer text-left font-semibold text-slate-900 hover:underline min-w-0 truncate"
              >
                {caregiver.full_name}
              </button>
              <div className="col-span-4 text-slate-700 min-w-0 truncate">{caregiver.email}</div>
              <div className="col-span-2 text-slate-700 min-w-0 truncate">{caregiver.role}</div>
              <div className="col-span-1 min-w-0">
                <span
                  className={
                    caregiver.status === "ACTIVE"
                      ? "rounded-full bg-emerald-50 px-2 py-1 text-xs font-semibold text-emerald-700"
                      : "rounded-full bg-amber-50 px-2 py-1 text-xs font-semibold text-amber-700"
                  }
                >
                  {caregiver.status}
                </span>
              </div>
              <div className="col-span-1 text-xs text-slate-600 min-w-0 truncate">
                {formatDate(caregiver.created_at)}
              </div>
              <div className="col-span-2 min-w-0">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setEditTarget(caregiver);
                      const parts = caregiver.full_name.trim().split(/\s+/);
                      const first = parts.length === 1 ? parts[0] : parts.slice(0, -1).join(" ");
                      const last = parts.length === 1 ? "" : parts[parts.length - 1];
                      setEditFirstName(first);
                      setEditLastName(last);
                      setEditEmail(caregiver.email);
                      setEditError(null);
                      setEditSuccess(null);
                    }}
                    className="rounded border border-slate-300 px-2 py-1 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => openDeleteModal(caregiver)}
                    className="rounded border border-slate-300 px-2 py-1 text-xs font-medium text-rose-700 transition hover:bg-rose-50"
                  >
                    Delete
                  </button>
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      {filteredCaregivers.length > 0 && (
        <div className="mt-4 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => setCurrentPage((page) => Math.max(1, page - 1))}
            disabled={currentPage === 1}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Previous
          </button>
          <div className="flex items-center gap-1">
            {pageNumbers.map((page) => (
              <button
                key={page}
                type="button"
                onClick={() => setCurrentPage(page)}
                aria-current={page === currentPage ? "page" : undefined}
                className={
                  page === currentPage
                    ? "rounded-lg bg-blue-700 px-3 py-1.5 text-sm font-semibold text-white"
                    : "rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
                }
              >
                {page}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() =>
              setCurrentPage((page) => Math.min(totalPages, page + 1))
            }
            disabled={currentPage === totalPages}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Next
          </button>
        </div>
      )}

      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-modal-title"
        >
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <h2 id="delete-modal-title" className="text-lg font-bold text-slate-900">
              Remove staff
            </h2>
            <p className="mt-2 text-sm text-slate-600">
              {deleteTarget.full_name} ({deleteTarget.email})
            </p>

            {assignedPatients.length > 0 ? (
              <>
                <p className="mt-3 text-sm text-slate-700">
                  This staff has <strong>{assignedPatients.length}</strong> assigned
                  patient{assignedPatients.length !== 1 ? "s" : ""}. Transfer them to
                  another staff member before deleting.
                </p>
                <label className="mt-3 block text-xs font-semibold text-slate-600">
                  Transfer patients to
                </label>
                <select
                  value={transferToId}
                  onChange={(e) => setTransferToId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-200"
                >
                  <option value="">Select a staff member</option>
                  {caregivers
                    .filter(
                      (c) =>
                        c.status === "ACTIVE" &&
                        c.id !== deleteTarget.id,
                    )
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.full_name} ({c.role})
                      </option>
                    ))}
                </select>
                {caregivers.filter(
                  (c) => c.status === "ACTIVE" && c.id !== deleteTarget.id,
                ).length === 0 && (
                  <p className="mt-2 text-xs text-amber-700">
                    No other active staff to transfer to. Add another caregiver first.
                  </p>
                )}
              </>
            ) : (
              <p className="mt-3 text-sm text-slate-600">
                Are you sure you want to remove this{" "}
                {deleteTarget.status === "INVITED" ? "invitation" : "staff member"}?
                This cannot be undone.
              </p>
            )}

            {deleteError && (
              <p className="mt-3 rounded-lg border-2 border-rose-300 bg-rose-50 px-3 py-2 text-sm font-semibold text-rose-950">
                {deleteError}
              </p>
            )}

            <div className="mt-6 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={closeDeleteModal}
                disabled={deleteLoading}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
              >
                Cancel
              </button>
              {assignedPatients.length > 0 ? (
                <button
                  type="button"
                  onClick={transferAndDelete}
                  disabled={
                    deleteLoading ||
                    !transferToId.trim() ||
                    caregivers.filter(
                      (c) =>
                        c.status === "ACTIVE" && c.id !== deleteTarget.id,
                    ).length === 0
                  }
                  className="rounded-lg bg-rose-600 px-3 py-2 text-sm font-semibold text-white transition hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {deleteLoading ? "Transferring…" : "Transfer and delete"}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={confirmDelete}
                  disabled={deleteLoading}
                  className="rounded-lg bg-rose-600 px-3 py-2 text-sm font-semibold text-white transition hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {deleteLoading ? "Removing…" : "Delete"}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {editTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-modal-title"
        >
          <form
            onSubmit={(e) => submitEdit(e)}
            className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl"
          >
            <h2 id="edit-modal-title" className="text-lg font-bold text-slate-900">
              Edit staff
            </h2>
            <p className="mt-2 text-sm text-slate-600">Update name and email for this staff member.</p>

            <div className="mt-4 grid gap-2 sm:grid-cols-2 sm:gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600">First name</label>
                <input
                  value={editFirstName}
                  onChange={(e) => setEditFirstName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-200"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600">Last name</label>
                <input
                  value={editLastName}
                  onChange={(e) => setEditLastName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-200"
                />
              </div>
            </div>

            <label className="mt-3 block text-xs font-semibold text-slate-600">Email</label>
            <input
              type="email"
              value={editEmail}
              onChange={(e) => setEditEmail(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-200"
            />

            {editError && <p className="mt-3 text-sm text-rose-600">{editError}</p>}

            <div className="mt-6 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={closeEditModal}
                disabled={editLoading}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={editLoading}
                className="rounded-lg bg-blue-700 px-3 py-2 text-sm font-semibold text-white transition hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-70"
              >
                {editLoading ? "Saving..." : "Save"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
