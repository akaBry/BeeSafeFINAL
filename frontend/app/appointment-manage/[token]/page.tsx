"use client";

import { useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { Mic } from "lucide-react";

const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:4000";

type ManageAppointment = {
  id: string;
  patient_name: string;
  contact_email: string | null;
  room: string | null;
  reason: string | null;
  transportation_required: boolean | null;
  transportation_notes: string | null;
  transportation_pickup_at: string | null;
  contact_post_visit_notes: string | null;
  contact_post_visit_notes_submitted_at: string | null;
  start_at: string;
  end_at: string;
  status: string;
};

type SpeechRecognitionAlternativeLike = {
  transcript?: string;
};

type SpeechRecognitionResultLike = {
  0?: SpeechRecognitionAlternativeLike;
};

type SpeechRecognitionEventLike = {
  results?: ArrayLike<SpeechRecognitionResultLike>;
};

type SpeechRecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

type SpeechWindow = Window & {
  SpeechRecognition?: SpeechRecognitionConstructor;
  webkitSpeechRecognition?: SpeechRecognitionConstructor;
};

export default function AppointmentManagePage() {
  const params = useParams<{ token: string }>();
  const token = params?.token ?? "";
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  const [appointment, setAppointment] = useState<ManageAppointment | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [postNotesOnlyMode, setPostNotesOnlyMode] = useState(false);

  const [startAt, setStartAt] = useState("");
  const [endAt, setEndAt] = useState("");
  const [room, setRoom] = useState("");
  const [reason, setReason] = useState("");
  const [messageToCaregiver, setMessageToCaregiver] = useState("");
  const [postVisitNotes, setPostVisitNotes] = useState("");
  const [activeDictationTarget, setActiveDictationTarget] = useState<
    "message" | "postVisitNotes" | null
  >(null);

  function toLocalInputValue(iso: string) {
    const date = new Date(iso);
    const pad = (n: number) => String(n).padStart(2, "0");
    const yyyy = date.getFullYear();
    const mm = pad(date.getMonth() + 1);
    const dd = pad(date.getDate());
    const hh = pad(date.getHours());
    const min = pad(date.getMinutes());
    return `${yyyy}-${mm}-${dd}T${hh}:${min}`;
  }

  async function loadAppointment() {
    if (!token) return;
    setLoading(true);
    setError(null);

    try {
      const res = await fetch(`${API_BASE}/api/appointments/manage/${token}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error ?? "Could not load appointment");
      }

      const appt = data.appointment as ManageAppointment;
      setAppointment(appt);
      setStartAt(toLocalInputValue(appt.start_at));
      setEndAt(toLocalInputValue(appt.end_at));
      setRoom(appt.room ?? "");
      setReason(appt.reason ?? "");
      setPostVisitNotes(appt.contact_post_visit_notes ?? "");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not load appointment");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    // This mode is used from email links when we only want post-visit notes.
    const params = new URLSearchParams(window.location.search);
    setPostNotesOnlyMode(params.get("mode") === "post-notes");
  }, []);

  useEffect(() => {
    loadAppointment();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  useEffect(() => {
    if (!success) return;
    const t = window.setTimeout(() => setSuccess(null), 10000);
    return () => window.clearTimeout(t);
  }, [success]);

  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // Swallow cleanup errors; the browser may have already ended capture.
        }
      }
      setActiveDictationTarget(null);
    };
  }, []);

  function handleSpeechToText(target: "message" | "postVisitNotes") {
    if (typeof window === "undefined") {
      setError("Speech-to-text is not available in this environment.");
      return;
    }

    const speechWindow = window as SpeechWindow;
    const SpeechRecognitionCtor =
      speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition;

    if (!SpeechRecognitionCtor) {
      setError("Speech-to-text is not supported in this browser.");
      return;
    }

    if (activeDictationTarget === target && recognitionRef.current) {
      // Tapping the same mic button acts as a stop toggle.
      recognitionRef.current.stop();
      setActiveDictationTarget(null);
      return;
    }

    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // We still continue so users can switch between message and notes dictation.
      }
    }

    const recognition = new SpeechRecognitionCtor();
    recognition.lang = "en-US";
    recognition.continuous = false;
    recognition.interimResults = false;

    recognition.onresult = (event: SpeechRecognitionEventLike) => {
      const transcript = Array.from(
        event.results ?? ([] as SpeechRecognitionResultLike[]),
      )
        .map((result) => result?.[0]?.transcript ?? "")
        .join(" ")
        .trim();

      if (transcript) {
        // Append spoken text so manual typing and dictation can be mixed naturally.
        if (target === "message") {
          setMessageToCaregiver((prev) =>
            prev ? `${prev} ${transcript}` : transcript,
          );
        } else {
          setPostVisitNotes((prev) => (prev ? `${prev} ${transcript}` : transcript));
        }
      }
    };

    recognition.onerror = () => {
      setError("Could not capture speech from microphone.");
      setActiveDictationTarget(null);
    };

    recognition.onend = () => {
      setActiveDictationTarget(null);
    };

    recognitionRef.current = recognition;
    setError(null);
    setActiveDictationTarget(target);
    recognition.start();
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (!startAt || !endAt) {
      setError("Start and end time are required.");
      return;
    }
    if (new Date(endAt) <= new Date(startAt)) {
      setError("End time must be after start time.");
      return;
    }

    setSaving(true);
    try {
      const res = await fetch(`${API_BASE}/api/appointments/manage/${token}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update",
          start_at: startAt,
          end_at: endAt,
          room: room.trim() || null,
          reason: reason.trim() || null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error ?? "Could not save changes");
      }

      setSuccess("Appointment updated.");
      await loadAppointment();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not save changes");
    } finally {
      setSaving(false);
    }
  }

  async function handleCancelAppointment() {
    setError(null);
    setSuccess(null);
    setSaving(true);

    try {
      const res = await fetch(`${API_BASE}/api/appointments/manage/${token}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "cancel" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error ?? "Could not cancel appointment");
      }

      setSuccess("Appointment cancelled.");
      await loadAppointment();
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "Could not cancel appointment",
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleSendMessage() {
    setError(null);
    setSuccess(null);

    const message = messageToCaregiver.trim();
    if (!message) {
      setError("Please enter a message for the caregiver.");
      return;
    }

    setSaving(true);
    try {
      const res = await fetch(`${API_BASE}/api/appointments/manage/${token}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "message", message }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error ?? "Could not send message");
      }
      setMessageToCaregiver("");
      setSuccess("Message sent to caregiver team.");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not send message");
    } finally {
      setSaving(false);
    }
  }

  async function handleSubmitPostVisitNotes() {
    setError(null);
    setSuccess(null);

    const notes = postVisitNotes.trim();
    if (!notes) {
      setError("Please enter post-appointment notes.");
      return;
    }

    setSaving(true);
    try {
      const res = await fetch(`${API_BASE}/api/appointments/manage/${token}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "post_visit_notes", post_visit_notes: notes }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error ?? "Could not save post-appointment notes");
      }
      setSuccess("Post-appointment notes submitted.");
      await loadAppointment();
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not save post-appointment notes",
      );
    } finally {
      setSaving(false);
    }
  }

  const canSubmitPostVisitNotes =
    // Notes open after the appointment is done, but never while it is still in progress.
    appointment?.status === "COMPLETED" ||
    (appointment
      ? appointment.status !== "IN_PROGRESS" &&
        new Date(appointment.end_at) <= new Date()
      : false);
  const isCompleted = appointment?.status === "COMPLETED";
  const actionButtonClass =
    "inline-flex w-full items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60";
  const getSpeechButtonClass = (isActive: boolean) =>
    `inline-flex w-full items-center justify-center gap-2 rounded-lg border px-4 py-2 text-sm font-semibold transition ${
      isActive
        ? "border-rose-300 bg-rose-50 text-rose-700 hover:bg-rose-100"
        : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
    }`;

  return (
    <main className="min-h-screen bg-slate-100 px-6 py-10">
      <div className="mx-auto max-w-6xl">
      <div className="rounded-3xl bg-white p-6 shadow-xl ring-1 ring-black/5">
        <h1 className="text-xl font-extrabold text-slate-900">Manage Appointment</h1>
        <p className="mt-1 text-sm text-slate-500">
          {postNotesOnlyMode
            ? "Share post-appointment notes with the caregiver team."
            : "Update details, send a message to the caregiver team, or cancel this appointment."}
        </p>

        {loading && <p className="mt-4 text-sm text-slate-600">Loading...</p>}
        {(error || success) && (
          <div
            className={
              success
                ? "mt-4 flex items-start gap-3 rounded-xl border-2 border-emerald-300 bg-emerald-50 px-4 py-3 shadow-sm"
                : "mt-4 flex items-start gap-3 rounded-xl border-2 border-rose-300 bg-rose-50 px-4 py-3 shadow-sm"
            }
            role="alert"
            aria-live="polite"
          >
            <span
              className={
                success
                  ? "mt-0.5 text-lg leading-none text-emerald-700"
                  : "mt-0.5 text-lg leading-none text-rose-700"
              }
              aria-hidden
            >
              {success ? "✓" : "!"}
            </span>
            <p
              className={
                success
                  ? "min-w-0 flex-1 text-sm font-semibold text-emerald-950"
                  : "min-w-0 flex-1 text-sm font-semibold text-rose-950"
              }
            >
              {success ?? error}
            </p>
            <button
              type="button"
              onClick={() => {
                setError(null);
                setSuccess(null);
              }}
              className={
                success
                  ? "shrink-0 rounded-lg px-2 py-1 text-xs font-bold text-emerald-800 underline-offset-2 hover:underline"
                  : "shrink-0 rounded-lg px-2 py-1 text-xs font-bold text-rose-800 underline-offset-2 hover:underline"
              }
            >
              Dismiss
            </button>
          </div>
        )}

        {!loading && appointment && (
          <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-2">
            {!postNotesOnlyMode && !isCompleted && (
              <form
                onSubmit={handleSave}
                className="space-y-4 rounded-2xl border border-slate-200 bg-slate-50/60 p-4"
              >
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm">
                  <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Patient
                  </span>
                  <div className="mt-1 font-semibold text-slate-900">{appointment.patient_name}</div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm">
                  <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Status
                  </span>
                  <div className="mt-1 font-semibold text-slate-900">
                    {appointment.status.replaceAll("_", " ")}
                  </div>
                </div>
              </div>

              {appointment.contact_email && (
                <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-900">
                  <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Contact Email
                  </span>
                  <div className="mt-1 font-semibold">{appointment.contact_email}</div>
                </div>
              )}

              <label className="block text-sm">
                <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                  Start Time
                </span>
                <input
                  type="datetime-local"
                  value={startAt}
                  onChange={(e) => setStartAt(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900"
                />
              </label>

              <label className="block text-sm">
                <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                  End Time
                </span>
                <input
                  type="datetime-local"
                  value={endAt}
                  onChange={(e) => setEndAt(e.target.value)}
                  min={startAt || undefined}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900"
                />
              </label>

              <label className="block text-sm">
                <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                  Location / Room
                </span>
                <input
                  value={room}
                  onChange={(e) => setRoom(e.target.value)}
                  placeholder="Room"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900"
                />
              </label>

              <label className="block text-sm">
                <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                  Reason / Notes
                </span>
                <input
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Reason"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900"
                />
              </label>

              <div className="flex flex-wrap gap-2">
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800"
                >
                  {saving ? "Saving..." : "Save Changes"}
                </button>
                {appointment.status !== "IN_PROGRESS" &&
                  appointment.status !== "COMPLETED" && (
                    <button
                      type="button"
                      onClick={handleCancelAppointment}
                      disabled={saving}
                      className="rounded-lg border border-red-300 bg-red-50 px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-100"
                    >
                      Cancel Appointment
                    </button>
                  )}
              </div>
              </form>
            )}

            {!postNotesOnlyMode && isCompleted && (
              <div className="space-y-4 rounded-2xl border border-slate-200 bg-slate-50/60 p-4">
                <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-600">
                  This appointment is completed. Details are now read-only.
                </div>

                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm">
                    <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                      Patient
                    </span>
                    <div className="mt-1 font-semibold text-slate-900">
                      {appointment.patient_name}
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm">
                    <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                      Status
                    </span>
                    <div className="mt-1 font-semibold text-slate-900">
                      {appointment.status.replaceAll("_", " ")}
                    </div>
                  </div>
                </div>

                {appointment.contact_email && (
                  <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-900">
                    <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                      Contact Email
                    </span>
                    <div className="mt-1 font-semibold">{appointment.contact_email}</div>
                  </div>
                )}

                <label className="block text-sm">
                  <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                    Start Time
                  </span>
                  <input
                    type="datetime-local"
                    value={startAt}
                    readOnly
                    disabled
                    className="w-full rounded-lg border border-slate-300 bg-slate-100 px-3 py-2 text-slate-700"
                  />
                </label>

                <label className="block text-sm">
                  <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                    End Time
                  </span>
                  <input
                    type="datetime-local"
                    value={endAt}
                    readOnly
                    disabled
                    className="w-full rounded-lg border border-slate-300 bg-slate-100 px-3 py-2 text-slate-700"
                  />
                </label>

                <label className="block text-sm">
                  <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                    Location / Room
                  </span>
                  <input
                    value={room}
                    readOnly
                    disabled
                    className="w-full rounded-lg border border-slate-300 bg-slate-100 px-3 py-2 text-slate-700"
                  />
                </label>

                <label className="block text-sm">
                  <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                    Reason / Notes
                  </span>
                  <input
                    value={reason}
                    readOnly
                    disabled
                    className="w-full rounded-lg border border-slate-300 bg-slate-100 px-3 py-2 text-slate-700"
                  />
                </label>
              </div>
            )}

            {!postNotesOnlyMode && !isCompleted && (
              <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/60 p-4">
                <h2 className="text-sm font-bold text-slate-900">Message Caregiver Team</h2>
                <p className="text-xs text-slate-500">
                  Send a note to the assigned caregiver team about this appointment.
                </p>
                <textarea
                  value={messageToCaregiver}
                  onChange={(e) => setMessageToCaregiver(e.target.value)}
                  placeholder="Ask for a follow-up or share request details..."
                  className="min-h-[180px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900"
                />
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => handleSpeechToText("message")}
                    className={getSpeechButtonClass(activeDictationTarget === "message")}
                    aria-pressed={activeDictationTarget === "message"}
                  >
                    <Mic className="h-4 w-4" />
                    {activeDictationTarget === "message"
                      ? "Stop Dictation"
                      : "Use Speech-to-Text"}
                  </button>
                  <button
                    type="button"
                    onClick={handleSendMessage}
                    disabled={saving}
                    className={actionButtonClass}
                  >
                    {saving ? "Sending..." : "Message Caregiver"}
                  </button>
                </div>
              </div>
            )}

            {canSubmitPostVisitNotes && (
              <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/60 p-4">
              <h2 className="text-sm font-bold text-slate-900">Post-Appointment Notes</h2>
              <p className="text-xs text-slate-500">
                Share what happened at the appointment so the caregiver team can review it.
              </p>
              <textarea
                value={postVisitNotes}
                onChange={(e) => setPostVisitNotes(e.target.value)}
                placeholder="Example: Appointment completed at 2:15 PM. Provider recommended reducing sodium intake and follow-up lab work in 2 weeks."
                className="min-h-[180px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900"
              />
              {appointment.contact_post_visit_notes_submitted_at && (
                <div className="text-xs text-slate-500">
                  Last submitted:{" "}
                  {new Date(
                    appointment.contact_post_visit_notes_submitted_at,
                  ).toLocaleString()}
                </div>
              )}
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => handleSpeechToText("postVisitNotes")}
                  className={getSpeechButtonClass(
                    activeDictationTarget === "postVisitNotes",
                  )}
                  aria-pressed={activeDictationTarget === "postVisitNotes"}
                >
                  <Mic className="h-4 w-4" />
                  {activeDictationTarget === "postVisitNotes"
                    ? "Stop Dictation"
                    : "Use Speech-to-Text"}
                </button>
                <button
                  type="button"
                  onClick={handleSubmitPostVisitNotes}
                  disabled={saving}
                  className={actionButtonClass}
                >
                  {saving ? "Submitting..." : "Submit Post-Visit Notes"}
                </button>
              </div>
              </div>
            )}
          </div>
        )}
      </div>
      </div>
    </main>
  );
}
