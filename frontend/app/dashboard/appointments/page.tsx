"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";

type AppointmentStatus =
  | "UPCOMING"
  | "COMING_SOON"
  | "IN_PROGRESS"
  | "COMPLETED"
  | "CANCELLED";

type Appointment = {
  id: string;
  patient_id: string;
  name: string;
  contactEmail: string;
  locationType: "INTERNAL" | "EXTERNAL";
  externalAddress: string | null;
  room: string;
  reason: string;
  transportationRequired: boolean;
  transportationNotes: string;
  transportationPickupAt: string | null;
  contactPostVisitNotes: string | null;
  contactPostVisitNotesSubmittedAt: string | null;
  startAt: string;
  endAt: string;
  reminderMinutesBefore: number;
  status: AppointmentStatus;
};

type SummaryGeneratorOutput = Array<
  { generated_text?: string } | Array<{ generated_text?: string }>
>;

type SummaryGenerator = (
  input: string,
  options: { max_new_tokens: number; temperature: number },
) => Promise<SummaryGeneratorOutput>;

type PatientOption = {
  id: string;
  full_name: string;
};

type AppointmentTab =
  | "coming_soon"
  | "in_progress"
  | "completed"
  | "cancelled";

const PAGE_SIZE = 5;
const APPOINTMENTS_API_PAGE_SIZE = 100;

const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:4000";

function cn(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(" ");
}

const REASON_OPTIONS = [
  "Dialysis Treatment",
  "Physical Therapy",
  "Occupational Therapy",
  "Speech Therapy",
  "Follow-up Evaluation",
  "Medication Management",
  "Pain Management",
  "Orthopedic Consultation",
  "Neurology Consultation",
  "Imaging (X-ray/MRI/CT)",
  "Lab Work",
  "Other",
] as const;

function formatTime(value: string) {
  return new Date(value).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });
}

function formatDate(value: string) {
  return new Date(value).toLocaleDateString([], {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function sortByStartAt(
  items: Appointment[],
  direction: "asc" | "desc" = "asc",
) {
  const factor = direction === "asc" ? 1 : -1;
  const toSortableTime = (value: string) => {
    const direct = Date.parse(value);
    if (Number.isFinite(direct)) return direct;

    // Handle DB timestamp strings like "YYYY-MM-DD HH:mm:ss+00"
    const normalized = value.replace(" ", "T");
    const fallback = Date.parse(normalized);
    if (Number.isFinite(fallback)) return fallback;

    return null;
  };

  return [...items].sort((a, b) => {
    const aStart = toSortableTime(a.startAt);
    const bStart = toSortableTime(b.startAt);

    if (aStart !== null && bStart !== null) {
      const timeDiff = (aStart - bStart) * factor;
      if (timeDiff !== 0) return timeDiff;
    } else if (aStart === null && bStart !== null) {
      return 1;
    } else if (aStart !== null && bStart === null) {
      return -1;
    }

    const aEnd = toSortableTime(a.endAt);
    const bEnd = toSortableTime(b.endAt);
    if (aEnd !== null && bEnd !== null) {
      const endDiff = (aEnd - bEnd) * factor;
      if (endDiff !== 0) return endDiff;
    } else if (aEnd === null && bEnd !== null) {
      return 1;
    } else if (aEnd !== null && bEnd === null) {
      return -1;
    }

    return a.id.localeCompare(b.id);
  });
}

function isSameCalendarDay(a: Date, b: Date) {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function getNowForDateTimeLocal() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  const hours = String(now.getHours()).padStart(2, "0");
  const minutes = String(now.getMinutes()).padStart(2, "0");
  return `${year}-${month}-${day}T${hours}:${minutes}`;
}

function normalizeNotesForSummary(notes: string) {
  return notes.replace(/\s+/g, " ").trim();
}

function splitIntoSentences(text: string) {
  return text
    .split(/(?<=[.!?])\s+/)
    .map((part) => part.trim())
    .filter(Boolean);
}

function buildFallbackSummaryFromNotes(notes: string) {
  const compact = normalizeNotesForSummary(notes);
  const sentences = splitIntoSentences(compact);
  const first = sentences[0] ?? compact;
  const second = sentences[1] ?? "No additional clinical observations documented.";
  const third =
    sentences[2] ??
    "Review the full note and confirm next steps with the provider if needed.";

  return [
    `Visit Outcome: ${first}`,
    `Clinical Observations: ${second}`,
    `Follow-Up Actions: ${third}`,
    "Risks/Alerts: None explicitly documented. Monitor for changes and escalate concerns.",
  ].join("\n");
}

function parseSummarySections(summaryText: string) {
  const sectionLabels = [
    "Visit Outcome:",
    "Clinical Observations:",
    "Follow-Up Actions:",
    "Risks/Alerts:",
  ] as const;

  return summaryText
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const label = sectionLabels.find((sectionLabel) =>
        line.startsWith(sectionLabel),
      );
      if (!label) {
        return {
          label: "Summary",
          body: line,
        };
      }

      return {
        label: label.replace(":", ""),
        body: line.slice(label.length).trim(),
      };
    });
}

function isLowQualityModelSummary(text: string) {
  const normalized = text.trim().toLowerCase();
  if (!normalized) return true;
  if (normalized.includes("scheduled appointments for a caregiver")) return true;

  const hasRequiredSections =
    normalized.includes("visit outcome:") &&
    normalized.includes("clinical observations:") &&
    normalized.includes("follow-up actions:") &&
    normalized.includes("risks/alerts:");

  return !hasRequiredSections;
}

function AppointmentsPageContent() {
  const searchParams = useSearchParams();
  const summarizerRef = useRef<SummaryGenerator | null>(null);
  const [appointmentIdFromUrl, setAppointmentIdFromUrl] = useState<
    string | null
  >(null);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedAppointment, setSelectedAppointment] =
    useState<Appointment | null>(null);

  const [patientOptions, setPatientOptions] = useState<PatientOption[]>([]);
  const [selectedPatientId, setSelectedPatientId] = useState("");
  const [newLocationType, setNewLocationType] = useState<
    "INTERNAL" | "EXTERNAL"
  >("INTERNAL");
  const [newExternalAddress, setNewExternalAddress] = useState("");
  const [newRoom, setNewRoom] = useState("");
  const [newReasonSelection, setNewReasonSelection] = useState("");
  const [newCustomReason, setNewCustomReason] = useState("");
  const [newTransportationNotes, setNewTransportationNotes] = useState("");
  const [newTransportationPickupAt, setNewTransportationPickupAt] =
    useState("");
  const [newContactEmail, setNewContactEmail] = useState("");
  const [newStartAt, setNewStartAt] = useState("");
  const [newEndAt, setNewEndAt] = useState("");
  const [reminderMinutes, setReminderMinutes] = useState("10");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [pageNotice, setPageNotice] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [addStep, setAddStep] = useState<1 | 2 | 3>(1);
  const [search, setSearch] = useState("");
  const [activeTab, setActiveTab] = useState<AppointmentTab>("coming_soon");
  const [comingSoonPage, setComingSoonPage] = useState(0);
  const [inProgressPage, setInProgressPage] = useState(0);
  const [completedPage, setCompletedPage] = useState(0);
  const [cancelledPage, setCancelledPage] = useState(0);
  const [summaryByAppointmentId, setSummaryByAppointmentId] = useState<
    Record<string, string>
  >({});
  const [showRawNotesByAppointmentId, setShowRawNotesByAppointmentId] =
    useState<Record<string, boolean>>({});
  const [summarizingAppointmentId, setSummarizingAppointmentId] = useState<
    string | null
  >(null);

  function getFinalReason() {
    return newReasonSelection === "Other"
      ? newCustomReason.trim()
      : newReasonSelection.trim();
  }

  const loadAppointments = useCallback(
    async (searchValue?: string) => {
      setLoading(true);
      try {
        type AppointmentApiRow = {
          id: string;
          patient_id: string;
          patient_name: string;
          contact_email: string | null;
          location_type: "INTERNAL" | "EXTERNAL" | null;
          external_address: string | null;
          room: string | null;
          reason: string | null;
          transportation_required: boolean | null;
          transportation_notes: string | null;
          transportation_pickup_at: string | null;
          contact_post_visit_notes: string | null;
          contact_post_visit_notes_submitted_at: string | null;
          start_at: string;
          end_at: string;
          reminder_minutes_before: number | null;
          status: AppointmentStatus;
        };
        const mapApiAppointment = (item: AppointmentApiRow): Appointment => ({
          id: item.id,
          patient_id: item.patient_id,
          name: item.patient_name,
          contactEmail: item.contact_email ?? "—",
          locationType:
            item.location_type === "EXTERNAL" ? "EXTERNAL" : "INTERNAL",
          externalAddress: item.external_address ?? null,
          room: item.room ?? "—",
          reason: item.reason ?? "—",
          transportationRequired: Boolean(item.transportation_required),
          transportationNotes: item.transportation_notes ?? "—",
          transportationPickupAt: item.transportation_pickup_at ?? null,
          contactPostVisitNotes: item.contact_post_visit_notes ?? null,
          contactPostVisitNotesSubmittedAt:
            item.contact_post_visit_notes_submitted_at ?? null,
          startAt: item.start_at,
          endAt: item.end_at,
          reminderMinutesBefore: item.reminder_minutes_before ?? 10,
          status: item.status,
        });

        const q = (searchValue ?? search).trim();
        const params = new URLSearchParams();
        if (q) params.set("search", q);
        params.set("limit", String(APPOINTMENTS_API_PAGE_SIZE));

        const allItems: AppointmentApiRow[] = [];
        let offset = 0;
        let expectedTotal: number | null = null;

        // Load every appointments page so tab counts (Completed/Cancelled/etc.) are global, not first-page only.
        while (true) {
          params.set("offset", String(offset));
          const res = await fetch(`${API_BASE}/api/appointments?${params.toString()}`, {
            credentials: "include",
          });

          if (!res.ok) {
            setFormError("Could not load appointments.");
            setAppointments([]);
            return;
          }

          const data = await res.json().catch(() => ({}));
          const items = (data?.appointments ?? []) as AppointmentApiRow[];
          allItems.push(...items);

          // Stop once we reach API-reported total; fallback to short-page termination if total is missing.
          const total = Number(data?.total);
          if (Number.isFinite(total) && total >= 0) {
            expectedTotal = total;
          }

          if (items.length < APPOINTMENTS_API_PAGE_SIZE) break;
          offset += APPOINTMENTS_API_PAGE_SIZE;
          if (expectedTotal !== null && allItems.length >= expectedTotal) break;
        }

        const mapped: Appointment[] = allItems.map(mapApiAppointment);
        setAppointments(mapped);

        if (appointmentIdFromUrl) {
          const target = mapped.find((item) => item.id === appointmentIdFromUrl);
          if (target) {
            setSelectedAppointment(target);
          } else {
            const selectedRes = await fetch(
              `${API_BASE}/api/appointments/${encodeURIComponent(appointmentIdFromUrl)}`,
              {
                credentials: "include",
              },
            );
            if (selectedRes.ok) {
              const selectedData = await selectedRes.json().catch(() => ({}));
              const item = selectedData?.appointment as
                | {
                    id: string;
                    patient_id: string;
                    patient_name: string;
                    contact_email: string | null;
                    location_type: "INTERNAL" | "EXTERNAL" | null;
                    external_address: string | null;
                    room: string | null;
                    reason: string | null;
                    transportation_required: boolean | null;
                    transportation_notes: string | null;
                    transportation_pickup_at: string | null;
                    contact_post_visit_notes: string | null;
                    contact_post_visit_notes_submitted_at: string | null;
                    start_at: string;
                    end_at: string;
                    reminder_minutes_before: number | null;
                    status: AppointmentStatus;
                  }
                | undefined;
              if (item?.id) {
                const mappedSingle = mapApiAppointment(item);
                setSelectedAppointment(mappedSingle);
                setAppointments((prev) =>
                  prev.some((appt) => appt.id === mappedSingle.id)
                    ? prev
                    : [...prev, mappedSingle],
                );
              }
            }
          }
        }
      } catch {
        setFormError("Could not connect to the server.");
        setAppointments([]);
      } finally {
        setLoading(false);
      }
    },
    [search, appointmentIdFromUrl],
  );

  useEffect(() => {
    const id = searchParams.get("appointmentId");
    setAppointmentIdFromUrl(id);
  }, [searchParams]);

  useEffect(() => {
    if (!pageNotice || pageNotice.type !== "success") return;
    const t = window.setTimeout(() => setPageNotice(null), 10000);
    return () => window.clearTimeout(t);
  }, [pageNotice]);

  useEffect(() => {
    async function init() {
      await loadAppointments();
      try {
        const res = await fetch(`${API_BASE}/api/patients`, {
          credentials: "include",
        });
        if (!res.ok) {
          setPatientOptions([]);
          return;
        }
        const data = await res.json().catch(() => ({}));
        const patients = (data?.patients ?? []) as PatientOption[];
        setPatientOptions(patients);
        setSelectedPatientId((prev) => prev || patients[0]?.id || "");
      } catch {
        setPatientOptions([]);
      }
    }

    init();
  }, [loadAppointments]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadAppointments(search);
      setComingSoonPage(0);
      setInProgressPage(0);
      setCompletedPage(0);
      setCancelledPage(0);
    }, 250);
    return () => clearTimeout(timer);
  }, [search, loadAppointments]);

  async function handleComplete() {
    if (!selectedAppointment) return;

    const appt = selectedAppointment;
    setPageNotice(null);
    if (appt.status === "CANCELLED") {
      setPageNotice({
        type: "error",
        message: "Cancelled appointments cannot be completed.",
      });
      return;
    }

    let res: Response;
    try {
      res = await fetch(
        `${API_BASE}/api/appointments/${appt.id}/complete`,
        {
          method: "PATCH",
          credentials: "include",
        },
      );
    } catch {
      setPageNotice({
        type: "error",
        message: "Could not connect to the server.",
      });
      return;
    }

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setPageNotice({
        type: "error",
        message: data?.error ?? "Could not complete appointment.",
      });
      return;
    }

    setPageNotice({
      type: "success",
      message: appt.name
        ? `Appointment completed for ${appt.name}.`
        : "Appointment completed.",
    });

    await loadAppointments();
    setSelectedAppointment(null);
  }

  async function handleDelete() {
    if (!selectedAppointment) return;

    if (selectedAppointment.status === "CANCELLED") {
      setPageNotice({
        type: "error",
        message: "This appointment has already been cancelled.",
      });
      return;
    }

    if (
      selectedAppointment.status === "IN_PROGRESS" ||
      selectedAppointment.status === "COMPLETED"
    ) {
      setPageNotice({
        type: "error",
        message: "In-progress or completed appointments cannot be cancelled.",
      });
      return;
    }

    const proceed = window.confirm(
      "Cancel this appointment? We’ll email the contact with options to request a new appointment time or message the caregiver team.",
    );
    if (!proceed) return;

    const res = await fetch(
      `${API_BASE}/api/appointments/${selectedAppointment.id}`,
      {
        method: "DELETE",
        credentials: "include",
      },
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setPageNotice({
        type: "error",
        message: data?.error ?? "Could not cancel appointment.",
      });
      return;
    }

    if (data?.contact_email_notified) {
      setPageNotice({
        type: "success",
        message:
          "Appointment cancelled. Contact has been emailed with a link to request a new appointment or message the caregiver.",
      });
    } else {
      setPageNotice({
        type: "success",
        message:
          "Appointment cancelled. Contact email notification was not sent.",
      });
    }

    await loadAppointments();
    setSelectedAppointment(null);
  }

  const generateSummaryForAppointment = useCallback(async (appointment: Appointment) => {
    const rawNotes = appointment.contactPostVisitNotes?.trim() ?? "";
    if (!rawNotes) return;
    try {
      setSummarizingAppointmentId(appointment.id);

      if (!summarizerRef.current) {
        const transformers = (await import("@huggingface/transformers")) as Record<
          string,
          unknown
        >;
        const pipeline = transformers.pipeline as (
          task: string,
          model: string,
        ) => Promise<unknown>;
        const generator = await pipeline(
          "text2text-generation",
          "Xenova/flan-t5-small",
        );
        summarizerRef.current = generator as SummaryGenerator;
      }

      const prompt = [
        "You are summarizing one completed appointment note for a caregiver.",
        // Keep this structure stable so summaries are easy to scan in the UI.
        "Use only the note content below.",
        "Return plain text only.",
        "Format exactly with these headings:",
        "Visit Outcome:",
        "Clinical Observations:",
        "Follow-Up Actions:",
        "Risks/Alerts:",
        "Keep each section concise and use plain language.",
        `Appointment Note: ${rawNotes}`,
      ].join("\n");

      const output = await summarizerRef.current(prompt, {
        max_new_tokens: 160,
        temperature: 0.2,
      });

      const first = output[0];
      const firstItem = Array.isArray(first) ? first[0] : first;
      const text =
        firstItem && "generated_text" in firstItem
          ? String(firstItem.generated_text ?? "").trim()
          : "";

      const finalSummary = isLowQualityModelSummary(text)
        ? buildFallbackSummaryFromNotes(rawNotes)
        : text;

      setSummaryByAppointmentId((prev) => ({
        ...prev,
        [appointment.id]: finalSummary,
      }));
    } catch (err) {
      // If the model call fails, still show a useful summary from the note text.
      setSummaryByAppointmentId((prev) => ({
        ...prev,
        [appointment.id]: buildFallbackSummaryFromNotes(rawNotes),
      }));
      setFormError(
        err instanceof Error
          ? `AI model unavailable, showing quick summary instead: ${err.message}`
          : "AI model unavailable, showing quick summary instead.",
      );
    } finally {
      setSummarizingAppointmentId(null);
    }
  }, []);

  useEffect(() => {
    if (!selectedAppointment?.contactPostVisitNotes?.trim()) return;
    if (summaryByAppointmentId[selectedAppointment.id]) return;
    if (summarizingAppointmentId === selectedAppointment.id) return;

    // Build the summary as soon as this appointment is opened.
    void generateSummaryForAppointment(selectedAppointment);
  }, [
    selectedAppointment,
    summarizingAppointmentId,
    summaryByAppointmentId,
    generateSummaryForAppointment,
  ]);

  async function handleAddAppointment(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setPageNotice(null);

    if (!validateAddStep(1) || !validateAddStep(2)) {
      return;
    }
    const finalReason = getFinalReason();

    setSaving(true);

    try {
      const reminder = Number(reminderMinutes);
      const res = await fetch(`${API_BASE}/api/appointments`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          patient_id: selectedPatientId,
          location_type: newLocationType,
          external_address:
            newLocationType === "EXTERNAL" ? newExternalAddress.trim() : null,
          room: newLocationType === "INTERNAL" ? newRoom.trim() : null,
          reason: finalReason,
          transportation_required: newLocationType === "EXTERNAL",
          transportation_notes:
            newLocationType === "EXTERNAL"
              ? newTransportationNotes.trim()
              : null,
          transportation_pickup_at:
            newLocationType === "EXTERNAL" ? newTransportationPickupAt : null,
          contact_email: newContactEmail.trim(),
          start_at: newStartAt,
          end_at: newEndAt,
          reminder_minutes_before: Number.isFinite(reminder) ? reminder : 10,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFormError(data?.error ?? "Could not create appointment.");
        setPageNotice({
          type: "error",
          message: data?.error ?? "Could not create appointment.",
        });
        return;
      }

      const dateLabel = newStartAt ? formatDate(newStartAt) : null;
      const dateSuffix = dateLabel ? ` for ${dateLabel}` : "";

      if (data?.manage_link_email_sent) {
        setPageNotice({
          type: "success",
          message: `Appointment created${dateSuffix}. Contact emailed at ${newContactEmail.trim().toLowerCase()}.`,
        });
      } else {
        setPageNotice({
          type: "success",
          message: `Appointment created${dateSuffix}, but contact email could not be sent to ${newContactEmail.trim().toLowerCase()}.`,
        });
      }

      setSelectedPatientId("");
      setNewLocationType("INTERNAL");
      setNewExternalAddress("");
      setNewRoom("");
      setNewReasonSelection("");
      setNewCustomReason("");
      setNewTransportationNotes("");
      setNewTransportationPickupAt("");
      setNewContactEmail("");
      setNewStartAt("");
      setNewEndAt("");
      setReminderMinutes("10");
      setShowAddModal(false);
      setAddStep(1);
      await loadAppointments();
    } finally {
      setSaving(false);
    }
  }

  function validateAddStep(step: 1 | 2 | 3) {
    const finalReason = getFinalReason();

    if (step === 1) {
      const missing: string[] = [];
      if (!selectedPatientId.trim()) missing.push("patient");
      if (!finalReason) missing.push("reason");
      if (!newContactEmail.trim()) missing.push("contact email");
      if (!newStartAt.trim()) missing.push("start time");
      if (!newEndAt.trim()) missing.push("end time");
      if (missing.length > 0) {
        setFormError(`Please provide: ${missing.join(", ")}.`);
        return false;
      }

      const startDate = new Date(newStartAt);
      const endDate = new Date(newEndAt);
      if (endDate <= startDate) {
        setFormError("End time must be after start time.");
        return false;
      }
      if (!isSameCalendarDay(startDate, endDate)) {
        setFormError("Appointment start and end must be on the same day.");
        return false;
      }
    }

    if (step === 2) {
      if (newLocationType === "INTERNAL" && !newRoom.trim()) {
        setFormError("Room is required for internal appointments.");
        return false;
      }
      if (newLocationType === "EXTERNAL" && !newExternalAddress.trim()) {
        setFormError("External address is required for external appointments.");
        return false;
      }
      if (newLocationType === "EXTERNAL" && !newTransportationNotes.trim()) {
        setFormError(
          "Transportation notes are required for external appointments.",
        );
        return false;
      }
      if (newLocationType === "EXTERNAL" && !newTransportationPickupAt.trim()) {
        setFormError(
          "Transportation pickup time is required for external appointments.",
        );
        return false;
      }
      if (
        newLocationType === "EXTERNAL" &&
        newTransportationPickupAt &&
        newStartAt &&
        new Date(newTransportationPickupAt) > new Date(newStartAt)
      ) {
        setFormError(
          "Transportation pickup time must be before or at appointment start time.",
        );
        return false;
      }
    }

    return true;
  }

  const comingSoon = useMemo(
    () =>
      sortByStartAt(
        appointments.filter(
          (a) => a.status === "UPCOMING" || a.status === "COMING_SOON",
        ),
        "asc",
      ),
    [appointments],
  );
  const inProgress = useMemo(
    () =>
      sortByStartAt(
        appointments.filter((a) => a.status === "IN_PROGRESS"),
        "asc",
      ),
    [appointments],
  );
  const completed = useMemo(
    () =>
      sortByStartAt(
        appointments.filter((a) => a.status === "COMPLETED"),
        "desc",
      ),
    [appointments],
  );
  const cancelled = useMemo(
    () =>
      // Show most recent cancellations first for quick follow-up context.
      sortByStartAt(
        appointments.filter((a) => a.status === "CANCELLED"),
        "desc",
      ),
    [appointments],
  );
  const activeTabItems = useMemo(() => {
    if (activeTab === "coming_soon") return comingSoon;
    if (activeTab === "in_progress") return inProgress;
    if (activeTab === "cancelled") return cancelled;
    return completed;
  }, [activeTab, comingSoon, inProgress, completed, cancelled]);
  const activeTabPage = useMemo(() => {
    if (activeTab === "coming_soon") return comingSoonPage;
    if (activeTab === "in_progress") return inProgressPage;
    if (activeTab === "cancelled") return cancelledPage;
    return completedPage;
  }, [activeTab, comingSoonPage, inProgressPage, completedPage, cancelledPage]);

  const isDeepLinkedAppointmentView = Boolean(appointmentIdFromUrl);
  const setActiveTabPage = useCallback(
    (page: number) => {
      if (activeTab === "coming_soon") {
        setComingSoonPage(page);
        return;
      }
      if (activeTab === "in_progress") {
        setInProgressPage(page);
        return;
      }
      if (activeTab === "cancelled") {
        setCancelledPage(page);
        return;
      }
      setCompletedPage(page);
    },
    [activeTab],
  );

  function renderList(items: Appointment[]) {
    if (loading) {
      return (
        <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600">
          Loading appointments...
        </div>
      );
    }

    if (items.length === 0) {
      return (
        <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600">
          None.
        </div>
      );
    }

    return (
      <div className="space-y-2">
        {items.map((appt) => {
          const isSelected = selectedAppointment?.id === appt.id;
          return (
            <button
              key={appt.id}
              type="button"
              onClick={() => setSelectedAppointment(appt)}
              className={cn(
                "w-full rounded-xl border px-4 py-3 text-left shadow-sm transition hover:bg-slate-50",
                isSelected
                  ? "border-blue-300 bg-blue-50/50 ring-2 ring-blue-200"
                  : "border-slate-200 bg-white",
              )}
            >
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="truncate text-sm font-bold text-slate-900">
                    {appt.name}
                  </div>
                  <div className="mt-1 truncate text-xs text-slate-500">
                    {appt.locationType === "EXTERNAL"
                      ? `External${appt.externalAddress ? ` • ${appt.externalAddress}` : ""}`
                      : `Room ${appt.room}`}{" "}
                    • {appt.reason}
                  </div>
                </div>
                <div className="shrink-0 text-xs font-semibold text-slate-700">
                  <div>{formatDate(appt.startAt)}</div>
                  <div>
                    {formatTime(appt.startAt)} - {formatTime(appt.endAt)}
                  </div>
                </div>
              </div>
            </button>
          );
        })}
      </div>
    );
  }

  function renderPaginationControls(
    totalItems: number,
    currentPage: number,
    onChange: (page: number) => void,
  ) {
    if (totalItems <= PAGE_SIZE) return null;
    const totalPages = Math.ceil(totalItems / PAGE_SIZE);

    return (
      <div className="mt-2 flex items-center justify-end gap-2 text-xs text-slate-600">
        <button
          type="button"
          disabled={currentPage === 0}
          onClick={() => onChange(Math.max(0, currentPage - 1))}
          className={cn(
            "rounded border px-2 py-1 font-semibold",
            currentPage === 0
              ? "cursor-not-allowed border-slate-200 text-slate-300"
              : "border-slate-300 text-slate-700 hover:bg-slate-50",
          )}
        >
          Previous
        </button>
        <span>
          Page {currentPage + 1} of {totalPages}
        </span>
        <button
          type="button"
          disabled={currentPage >= totalPages - 1}
          onClick={() =>
            onChange(Math.min(totalPages - 1, currentPage + 1))
          }
          className={cn(
            "rounded border px-2 py-1 font-semibold",
            currentPage >= totalPages - 1
              ? "cursor-not-allowed border-slate-200 text-slate-300"
              : "border-slate-300 text-slate-700 hover:bg-slate-50",
          )}
        >
          Next
        </button>
      </div>
    );
  }

  return (
    <div className="rounded-3xl bg-white p-6 shadow-xl ring-1 ring-black/5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900">
            Appointments
          </h1>
          {pageNotice && (
            <div
              className={
                pageNotice.type === "success"
                  ? "mt-3 flex items-start gap-3 rounded-xl border-2 border-emerald-300 bg-emerald-50 px-4 py-3 shadow-sm"
                  : "mt-3 flex items-start gap-3 rounded-xl border-2 border-rose-300 bg-rose-50 px-4 py-3 shadow-sm"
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
        </div>
        <button
          type="button"
          onClick={() => {
            setFormError(null);
            setAddStep(1);
            setShowAddModal(true);
          }}
          className="rounded-lg bg-blue-700 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-800"
        >
          Add Appointment
        </button>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="space-y-6">
          <div>
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by patient..."
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-500"
            />
          </div>

          <div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  setAppointmentIdFromUrl(null);
                  setActiveTab("coming_soon");
                }}
                className={cn(
                  "rounded-lg border px-3 py-2 text-sm font-semibold",
                  !isDeepLinkedAppointmentView && activeTab === "coming_soon"
                    ? "border-blue-300 bg-blue-50 text-blue-800"
                    : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50",
                )}
              >
                Coming Soon ({comingSoon.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setAppointmentIdFromUrl(null);
                  setActiveTab("in_progress");
                }}
                className={cn(
                  "rounded-lg border px-3 py-2 text-sm font-semibold",
                  !isDeepLinkedAppointmentView && activeTab === "in_progress"
                    ? "border-blue-300 bg-blue-50 text-blue-800"
                    : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50",
                )}
              >
                In Progress ({inProgress.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setAppointmentIdFromUrl(null);
                  setActiveTab("completed");
                }}
                className={cn(
                  "rounded-lg border px-3 py-2 text-sm font-semibold",
                  !isDeepLinkedAppointmentView && activeTab === "completed"
                    ? "border-blue-300 bg-blue-50 text-blue-800"
                    : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50",
                )}
              >
                Completed ({completed.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setAppointmentIdFromUrl(null);
                  setActiveTab("cancelled");
                }}
                className={cn(
                  "rounded-lg border px-3 py-2 text-sm font-semibold",
                  !isDeepLinkedAppointmentView && activeTab === "cancelled"
                    ? "border-blue-300 bg-blue-50 text-blue-800"
                    : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50",
                )}
              >
                Cancelled ({cancelled.length})
              </button>
            </div>
            <div className="mt-3">
              {renderList(
                activeTabItems.slice(
                  activeTabPage * PAGE_SIZE,
                  activeTabPage * PAGE_SIZE + PAGE_SIZE,
                ),
              )}
              {renderPaginationControls(
                activeTabItems.length,
                activeTabPage,
                setActiveTabPage,
              )}
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 p-4">
          <h2 className="text-sm font-extrabold text-slate-900">
            Appointment Details
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Click an appointment to view details.
          </p>

          {!selectedAppointment ? (
            <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600">
              No appointment selected.
            </div>
          ) : (
            <div className="mt-4 space-y-3">
              <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
                <div className="text-xs font-semibold text-slate-500">Name</div>
                <div className="mt-1 text-sm font-bold text-slate-900">
                  {selectedAppointment.name}
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
                <div className="text-xs font-semibold text-slate-500">
                  Contact Post-Visit Notes
                </div>
                {!showRawNotesByAppointmentId[selectedAppointment.id] && (
                  <div className="mt-1 text-[11px] font-semibold uppercase tracking-wide text-blue-700">
                    AI Summary
                  </div>
                )}
                {selectedAppointment.contactPostVisitNotes ? (
                  <>
                    {(() => {
                      const showRaw =
                        showRawNotesByAppointmentId[selectedAppointment.id];
                      const summaryText =
                        summaryByAppointmentId[selectedAppointment.id] ??
                        (summarizingAppointmentId === selectedAppointment.id
                          ? "Generating AI summary..."
                          : buildFallbackSummaryFromNotes(
                              selectedAppointment.contactPostVisitNotes,
                            ));

                      if (showRaw) {
                        return (
                          <div className="mt-1 whitespace-pre-line text-sm text-slate-700">
                            {selectedAppointment.contactPostVisitNotes}
                          </div>
                        );
                      }

                      // Present AI/fallback summary in consistent clinical sections.
                      const sections = parseSummarySections(summaryText);
                      return (
                        <div className="mt-2 rounded-xl border border-blue-100 bg-gradient-to-b from-blue-50 to-white p-3">
                          <div className="space-y-2">
                            {sections.map((section, index) => (
                              <div
                                key={`${section.label}-${index}`}
                                className="rounded-lg border border-blue-100/80 bg-white/80 px-3 py-2"
                              >
                                <div className="text-[11px] font-bold uppercase tracking-wide text-blue-700">
                                  {section.label}
                                </div>
                                <div className="mt-1 text-sm leading-relaxed text-slate-700">
                                  {section.body || "No details provided."}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })()}
                    {selectedAppointment.contactPostVisitNotesSubmittedAt && (
                      <div className="mt-2 text-xs text-slate-500">
                        Submitted:{" "}
                        {new Date(
                          selectedAppointment.contactPostVisitNotesSubmittedAt,
                        ).toLocaleString()}
                      </div>
                    )}
                    {summaryByAppointmentId[selectedAppointment.id] && (
                      <button
                        type="button"
                        onClick={() =>
                          setShowRawNotesByAppointmentId((prev) => ({
                            ...prev,
                            [selectedAppointment.id]: !prev[selectedAppointment.id],
                          }))
                        }
                        className="mt-3 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        {showRawNotesByAppointmentId[selectedAppointment.id]
                          ? "View AI Summary"
                          : "View Raw Notes"}
                      </button>
                    )}
                  </>
                ) : (
                  <div className="mt-1 text-sm text-slate-600">
                    No post-visit notes submitted yet.
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
                  <div className="text-xs font-semibold text-slate-500">
                    Time
                  </div>
                  <div className="mt-1 text-sm font-semibold text-slate-900">
                    {formatTime(selectedAppointment.startAt)} -{" "}
                    {formatTime(selectedAppointment.endAt)}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
                  <div className="text-xs font-semibold text-slate-500">Location</div>
                  <div className="mt-1 text-sm font-semibold text-slate-900">
                    {selectedAppointment.locationType === "EXTERNAL"
                      ? "External"
                      : "Internal"}
                  </div>
                  <div className="mt-1 text-sm text-slate-600">
                    {selectedAppointment.locationType === "EXTERNAL"
                      ? selectedAppointment.externalAddress ?? "No external address provided."
                      : `Room ${selectedAppointment.room}`}
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
                <div className="text-xs font-semibold text-slate-500">
                  Reason
                </div>
                <div className="mt-1 text-sm font-semibold text-slate-900">
                  {selectedAppointment.reason}
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
                <div className="text-xs font-semibold text-slate-500">
                  Contact Email
                </div>
                <div className="mt-1 text-sm font-semibold text-slate-900">
                  {selectedAppointment.contactEmail}
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
                <div className="text-xs font-semibold text-slate-500">
                  Status
                </div>
                <div className="mt-1 text-sm font-semibold text-slate-900">
                  {selectedAppointment.status.replaceAll("_", " ")}
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
                <div className="text-xs font-semibold text-slate-500">
                  Transportation
                </div>
                <div className="mt-1 text-sm font-semibold text-slate-900">
                  {selectedAppointment.transportationRequired
                    ? "Required"
                    : "Not required"}
                </div>
                <div className="mt-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Notes
                </div>
                <div className="mt-1 text-sm text-slate-700">
                  {selectedAppointment.transportationNotes &&
                  selectedAppointment.transportationNotes !== "—"
                    ? selectedAppointment.transportationNotes
                    : "No transportation notes provided."}
                </div>
                <div className="mt-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Pickup Time
                </div>
                <div className="mt-1 text-sm text-slate-700">
                  {selectedAppointment.transportationPickupAt
                    ? new Date(
                        selectedAppointment.transportationPickupAt,
                      ).toLocaleString()
                    : "No pickup time set."}
                </div>
              </div>

              {selectedAppointment.status !== "IN_PROGRESS" &&
                selectedAppointment.status !== "COMPLETED" &&
                selectedAppointment.status !== "CANCELLED" && (
                  <button
                    type="button"
                    onClick={handleDelete}
                    className="mt-2 w-full rounded-lg border border-red-300 bg-red-50 px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-100"
                  >
                    Cancel Appointment
                  </button>
                )}

              {selectedAppointment.status !== "COMPLETED" &&
                selectedAppointment.status !== "CANCELLED" && (
                <button
                  type="button"
                  onClick={handleComplete}
                  className="mt-2 w-full rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white transition hover:bg-blue-800"
                >
                  Complete Appointment
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-700/45 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl ring-1 ring-black/10">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-extrabold text-slate-900">
                Add Appointment
              </h2>
              <button
                type="button"
                onClick={() => {
                  setShowAddModal(false);
                  setAddStep(1);
                }}
                className="rounded-md px-2 py-1 text-sm text-slate-600 hover:bg-slate-100"
              >
                Close
              </button>
            </div>

            <form onSubmit={handleAddAppointment} className="space-y-3">
              <div className="grid grid-cols-3 gap-2">
                {[
                  { n: 1, label: "Date & Reason" },
                  { n: 2, label: "Location" },
                  { n: 3, label: "Notifications" },
                ].map((step) => (
                  <div
                    key={step.n}
                    className={cn(
                      "rounded-lg border px-2 py-1.5 text-center text-[11px] font-semibold",
                      addStep === step.n
                        ? "border-blue-300 bg-blue-50 text-blue-800"
                        : "border-slate-200 bg-slate-50 text-slate-600",
                    )}
                  >
                    {step.n}. {step.label}
                  </div>
                ))}
              </div>

              {addStep === 1 && (
                <div className="space-y-2">
                  <select
                    value={selectedPatientId}
                    onChange={(e) => setSelectedPatientId(e.target.value)}
                    required
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                  >
                    <option value="">Select Patient</option>
                    {patientOptions.map((patient) => (
                      <option key={patient.id} value={patient.id}>
                        {patient.full_name}
                      </option>
                    ))}
                  </select>

                  <input
                    type="email"
                    value={newContactEmail}
                    onChange={(e) => setNewContactEmail(e.target.value)}
                    placeholder="Appointment contact email"
                    required
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                  />

                  <input
                    type="datetime-local"
                    value={newStartAt}
                    onChange={(e) => setNewStartAt(e.target.value)}
                    min={getNowForDateTimeLocal()}
                    required
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                  />

                  <input
                    type="datetime-local"
                    value={newEndAt}
                    onChange={(e) => setNewEndAt(e.target.value)}
                    min={newStartAt || getNowForDateTimeLocal()}
                    required
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                  />

                  <select
                    value={newReasonSelection}
                    onChange={(e) => setNewReasonSelection(e.target.value)}
                    required
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                  >
                    <option value="">Select Reason</option>
                    {REASON_OPTIONS.map((reason) => (
                      <option key={reason} value={reason}>
                        {reason}
                      </option>
                    ))}
                  </select>

                  {newReasonSelection === "Other" && (
                    <input
                      value={newCustomReason}
                      onChange={(e) => setNewCustomReason(e.target.value)}
                      placeholder="Enter custom reason"
                      required
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                    />
                  )}
                </div>
              )}

              {addStep === 2 && (
                <div className="space-y-2">
                  <select
                    value={newLocationType}
                    onChange={(e) => {
                      const value =
                        e.target.value === "EXTERNAL" ? "EXTERNAL" : "INTERNAL";
                      setNewLocationType(value);
                      if (value === "INTERNAL") {
                        setNewTransportationNotes("");
                        setNewTransportationPickupAt("");
                        setNewExternalAddress("");
                      }
                    }}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                  >
                    <option value="INTERNAL">Internal (within facility)</option>
                    <option value="EXTERNAL">
                      External (outside facility)
                    </option>
                  </select>

                  {newLocationType === "INTERNAL" && (
                    <input
                      value={newRoom}
                      onChange={(e) => setNewRoom(e.target.value)}
                      placeholder="Room (required for internal)"
                      required
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                    />
                  )}

                  {newLocationType === "EXTERNAL" && (
                    <>
                      <input
                        value={newExternalAddress}
                        onChange={(e) => setNewExternalAddress(e.target.value)}
                        placeholder="External address"
                        required
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                      />
                      <div className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-800">
                        External appointment: transportation details are
                        required.
                      </div>

                      <textarea
                        value={newTransportationNotes}
                        onChange={(e) =>
                          setNewTransportationNotes(e.target.value)
                        }
                        placeholder="Transportation notes (pickup details, mobility support, etc.)"
                        required
                        className="min-h-[84px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                      />

                      <label className="block text-sm">
                        <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                          Transportation pickup time
                        </span>
                        <input
                          type="datetime-local"
                          value={newTransportationPickupAt}
                          onChange={(e) =>
                            setNewTransportationPickupAt(e.target.value)
                          }
                          min={getNowForDateTimeLocal()}
                          max={newStartAt || undefined}
                          required
                          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                        />
                      </label>
                    </>
                  )}
                </div>
              )}

              {addStep === 3 && (
                <div className="space-y-1">
                  <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600">
                    Send Reminder Before Appointment
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min={0}
                      value={reminderMinutes}
                      onChange={(e) => setReminderMinutes(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                    />
                    <span className="text-sm text-slate-600">minutes</span>
                  </div>
                </div>
              )}

              {formError && (
                <div className="text-xs text-red-600">{formError}</div>
              )}

              <div className="mt-3 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowAddModal(false);
                    setAddStep(1);
                  }}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <div className="flex items-center gap-2">
                  {addStep > 1 && (
                    <button
                      type="button"
                      onClick={() => {
                        setFormError(null);
                        setAddStep((prev) => (prev === 3 ? 2 : 1));
                      }}
                      className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Back
                    </button>
                  )}
                  {addStep < 3 ? (
                    <button
                      key="next-step"
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        setFormError(null);
                        if (validateAddStep(addStep)) {
                          setAddStep((prev) => (prev === 1 ? 2 : 3));
                        }
                      }}
                      className="rounded-lg bg-blue-700 px-3 py-2 text-sm font-semibold text-white"
                    >
                      Next
                    </button>
                  ) : (
                    <button
                      key="submit-appointment"
                      type="submit"
                      disabled={saving}
                      className="rounded-lg bg-blue-700 px-3 py-2 text-sm font-semibold text-white"
                    >
                      {saving ? "Adding..." : "Add Appointment"}
                    </button>
                  )}
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default function AppointmentsPage() {
  return (
    <Suspense
      fallback={
        <div className="rounded-3xl bg-white p-6 shadow-xl ring-1 ring-black/5">
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600">
            Loading appointments...
          </div>
        </div>
      }
    >
      <AppointmentsPageContent />
    </Suspense>
  );
}
