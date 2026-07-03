"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";

type CaregiverProfile = {
  status: string;
  created_at: string | null;
};

type AssignedPatient = {
  id: string;
  full_name: string;
  date_of_birth: string | null;
  assigned_at: string;
};

const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:4000";

const PATIENT_PAGE_SIZE = 10;

// Profile page showing a caregiver's details and their assigned patients.
export default function ProfilePage() {
  const params = useParams<{ name?: string }>();
  const searchParams = useSearchParams();
  const fullName = decodeURIComponent(params?.name ?? "Unknown");
  const caregiverId = searchParams.get("id") ?? "";
  const [caregiver, setCaregiver] = useState<CaregiverProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(true);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [assignedPatients, setAssignedPatients] = useState<AssignedPatient[]>(
    [],
  );
  const [patientsLoading, setPatientsLoading] = useState(true);
  const [patientsError, setPatientsError] = useState<string | null>(null);
  const [patientSearch, setPatientSearch] = useState("");
  const [patientPage, setPatientPage] = useState(1);

  useEffect(() => {
    // Loads caregiver status and join date from the API.
    async function loadCaregiverProfile() {
      if (!caregiverId) {
        setCaregiver(null);
        setProfileError("Caregiver ID is missing.");
        setProfileLoading(false);
        return;
      }

      try {
        setProfileLoading(true);
        setProfileError(null);

        const res = await fetch(
          `${API_BASE}/api/caregivers/${encodeURIComponent(caregiverId)}`,
          {
            credentials: "include",
          },
        );

        const data = (await res.json().catch(() => ({}))) as {
          error?: string;
          caregiver?: CaregiverProfile;
        };

        if (!res.ok) {
          setCaregiver(null);
          setProfileError(data.error ?? "Failed to load caregiver profile.");
          return;
        }

        setCaregiver(data.caregiver ?? null);
      } catch {
        setCaregiver(null);
        setProfileError("Could not connect to the server.");
      } finally {
        setProfileLoading(false);
      }
    }

    loadCaregiverProfile();
  }, [caregiverId]);

  // Converts a status string like "ACTIVE" into title case.
  function formatStatus(value: string | null | undefined) {
    if (!value) return "Unavailable";

    return value
      .toLowerCase()
      .split("_")
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(" ");
  }

  // Formats a date/time string into a readable medium date and short time.
  function formatDateTime(value: string | null | undefined) {
    if (!value) return "Unavailable";

    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) {
      return "Unavailable";
    }

    return new Intl.DateTimeFormat(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(parsed);
  }

  useEffect(() => {
    // Loads the list of patients assigned to this caregiver.
    async function loadAssignedPatients() {
      if (!caregiverId) {
        setAssignedPatients([]);
        setPatientsError("Caregiver ID is missing.");
        setPatientsLoading(false);
        return;
      }

      try {
        setPatientsLoading(true);
        setPatientsError(null);

        const res = await fetch(
          `${API_BASE}/api/caregivers/${encodeURIComponent(caregiverId)}/patients`,
          {
            credentials: "include",
          },
        );

        const data = (await res.json().catch(() => ({}))) as {
          error?: string;
          patients?: AssignedPatient[];
        };

        if (!res.ok) {
          setAssignedPatients([]);
          setPatientsError(data.error ?? "Failed to load assigned patients.");
          return;
        }

        setAssignedPatients(data.patients ?? []);
      } catch {
        setAssignedPatients([]);
        setPatientsError("Could not connect to the server.");
      } finally {
        setPatientsLoading(false);
      }
    }

    loadAssignedPatients();
  }, [caregiverId]);

  // Filters assigned patients by the search query.
  const filteredPatients = useMemo(() => {
    const q = patientSearch.trim().toLowerCase();
    if (!q) return assignedPatients;
    return assignedPatients.filter((p) =>
      p.full_name.toLowerCase().includes(q)
    );
  }, [assignedPatients, patientSearch]);

  // Resets to page 1 whenever the search changes.
  useEffect(() => {
    setPatientPage(1);
  }, [patientSearch]);

  const totalPatientPages = Math.max(1, Math.ceil(filteredPatients.length / PATIENT_PAGE_SIZE));

  // Gets the current page slice of filtered patients.
  const paginatedPatients = useMemo(() => {
    const start = (patientPage - 1) * PATIENT_PAGE_SIZE;
    return filteredPatients.slice(start, start + PATIENT_PAGE_SIZE);
  }, [filteredPatients, patientPage]);

  return (
    <div className="rounded-3xl bg-white p-6 shadow-xl ring-1 ring-black/5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900">
            Profile Information
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            View profile details for the selected caregiver.
          </p>
        </div>

        <Link
          href="/dashboard/caregivers"
          className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
        >
          Back to Caregivers
        </Link>
      </div>

      <div className="mt-6 rounded-2xl border border-slate-200 p-5">
        <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
          Full Name
        </div>
        <div className="mt-2 text-lg font-bold text-slate-900">{fullName}</div>

        <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div className="text-xs font-semibold text-slate-500">Status</div>
            <div className="mt-1 text-sm font-semibold text-slate-900">
              {profileLoading ? "Loading..." : formatStatus(caregiver?.status)}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div className="text-xs font-semibold text-slate-500">
              Added
            </div>
            <div className="mt-1 text-sm font-semibold text-slate-900">
              {profileLoading
                ? "Loading..."
                : formatDateTime(caregiver?.created_at)}
            </div>
          </div>
        </div>

        {profileError && (
          <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
            {profileError}
          </div>
        )}
      </div>

      <div className="mt-6 rounded-2xl border border-slate-200 p-5">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-sm font-extrabold text-slate-900">
            Assigned Patients
          </h2>
          <span className="text-xs font-semibold text-slate-500">
            {filteredPatients.length} of {assignedPatients.length} Patients
          </span>
        </div>
        <p className="mt-1 text-xs text-slate-500">
          Patients assigned to {fullName} will appear here.
        </p>
        <input
          type="text"
          placeholder="Search patients..."
          value={patientSearch}
          onChange={(e) => setPatientSearch(e.target.value)}
          className="mt-3 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-400 focus:outline-none"
        />

        {patientsLoading ? (
          <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">
            Loading assigned patients...
          </div>
        ) : patientsError ? (
          <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
            {patientsError}
          </div>
        ) : assignedPatients.length === 0 ? (
          <div className="mt-4 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 text-sm text-slate-600">
            No assigned patients yet.
          </div>
        ) : filteredPatients.length === 0 ? (
          <div className="mt-4 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 text-sm text-slate-600">
            No patients match your search.
          </div>
        ) : (
          <>
            <div className="mt-4 space-y-2">
              {paginatedPatients.map((patient) => (
                <div
                  key={patient.id}
                  className="rounded-xl border border-slate-200 bg-slate-50 p-3"
                >
                  <div className="text-sm font-semibold text-slate-900">
                    {patient.full_name}
                  </div>
                  <div className="text-xs text-slate-500">
                    DOB:{" "}
                    {patient.date_of_birth
                      ? new Date(patient.date_of_birth).toLocaleDateString()
                      : "N/A"}
                  </div>
                </div>
              ))}
            </div>
            {totalPatientPages > 1 && (
              <div className="mt-4 flex items-center justify-between gap-2">
                <span className="text-xs text-slate-500">
                  Page {patientPage} of {totalPatientPages}
                </span>
                <div className="flex gap-1">
                  <button
                    type="button"
                    onClick={() => setPatientPage((p) => Math.max(1, p - 1))}
                    disabled={patientPage === 1}
                    className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                  >
                    Prev
                  </button>
                  <button
                    type="button"
                    onClick={() => setPatientPage((p) => Math.min(totalPatientPages, p + 1))}
                    disabled={patientPage === totalPatientPages}
                    className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
