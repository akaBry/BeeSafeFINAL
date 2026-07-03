"use client";

import { FormEvent, useRef, useState, useEffect } from "react";
import { Mic } from "lucide-react";

type ChatMessage = {
  role: "user" | "assistant";
  text: string;
};

type UserClaims = {
  role: "ADMIN" | "NURSE" | "CAREGIVER";
};

type TextGenerator = (
  input: string,
  options: { max_new_tokens: number; temperature: number },
) => Promise<unknown>;

const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:4000";

type AppointmentDraft = {
  patient_name?: string;
  contact_email?: string;
  reason?: string;
  date?: string;
  start?: string;
  end?: string;
  location_type?: "INTERNAL" | "EXTERNAL";
  room?: string;
  external_address?: string;
  transportation_notes?: string;
  transportation_pickup_at?: string;
  reminder_minutes_before?: number;
};

type DraftFieldKey =
  | "patient_name"
  | "contact_email"
  | "reason"
  | "date"
  | "start"
  | "room"
  | "external_address"
  | "transportation_notes"
  | "transportation_pickup_at";

type AppointmentDraftKey = keyof AppointmentDraft;

type PatientRecord = {
  id: string;
  full_name: string;
  date_of_birth?: string | null;
  accessibility_needs?: unknown;
  medications?: string | null;
  allergies?: string | null;
  health_conditions?: string | null;
  health_history?: string | null;
  contact_info?: string | null;
};

type AppointmentPayload = {
  patient_id: string | null;
  patient_name: string;
  contact_email: string;
  reason: string;
  location_type: "INTERNAL" | "EXTERNAL";
  room: string | null;
  external_address: string | null;
  transportation_required: boolean;
  transportation_notes: string | null;
  transportation_pickup_at: string | null;
  start_at: string | null;
  end_at: string | null;
  reminder_minutes_before: number;
};

type AppointmentRecord = {
  id: string;
  patient_id: string;
  patient_name: string;
  location_type: "INTERNAL" | "EXTERNAL";
  external_address: string | null;
  room: string | null;
  reason: string | null;
  transportation_pickup_at: string | null;
  start_at: string;
  end_at: string;
  status:
    | "UPCOMING"
    | "COMING_SOON"
    | "IN_PROGRESS"
    | "COMPLETED"
    | "CANCELLED";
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

const KNOWN_REASONS = [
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
] as const;

// Maps free-text reason input to the closest known appointment reason.
function resolvePresetReason(value: string) {
  const normalized = value.trim().toLowerCase();
  if (!normalized) return null;

  const aliases: Record<string, (typeof KNOWN_REASONS)[number]> = {
    "x-ray": "Imaging (X-ray/MRI/CT)",
    xray: "Imaging (X-ray/MRI/CT)",
    mri: "Imaging (X-ray/MRI/CT)",
    ct: "Imaging (X-ray/MRI/CT)",
    imaging: "Imaging (X-ray/MRI/CT)",
    lab: "Lab Work",
    "lab work": "Lab Work",
  };

  if (aliases[normalized]) {
    return aliases[normalized];
  }

  const found = KNOWN_REASONS.find((item) => {
    const itemLower = item.toLowerCase();
    if (normalized === itemLower) return true;
    if (normalized.includes(itemLower)) return true;
    if (itemLower.includes(normalized) && normalized.length >= 4) return true;
    return false;
  });

  return found ?? null;
}

// Normalizes reason text to match known reason labels.
function normalizeReasonForDraft(reason: string): string {
  const resolved = resolvePresetReason(reason);
  return resolved ?? reason;
}

// Converts raw field keys into appointment draft keys.
function normalizeKey(rawKey: string) {
  const key = rawKey.trim().toLowerCase().replace(/\s+/g, "_");
  const map: Record<string, keyof AppointmentDraft> = {
    patient: "patient_name",
    patient_name: "patient_name",
    name: "patient_name",
    email: "contact_email",
    contact_email: "contact_email",
    reason: "reason",
    date: "date",
    start: "start",
    start_time: "start",
    end: "end",
    end_time: "end",
    location: "location_type",
    location_type: "location_type",
    room: "room",
    address: "external_address",
    external_address: "external_address",
    transportation_notes: "transportation_notes",
    transport_notes: "transportation_notes",
    pickup: "transportation_pickup_at",
    transportation_pickup_at: "transportation_pickup_at",
    reminder: "reminder_minutes_before",
    reminder_minutes_before: "reminder_minutes_before",
  };
  return map[key] ?? null;
}

// Cleans date-like text before parsing.
function normalizeDateInput(value: string) {
  return value
    .trim()
    .replace(/^[,;\s]+|[,;\s]+$/g, "")
    .replace(/[.?!]+$/g, "")
    .replace(/^(?:date\s*(?:is|=|:)\s*)/i, "")
    .replace(/^(?:on\s+)/i, "")
    .replace(/\b(\d{1,2})(st|nd|rd|th)\b/gi, "$1")
    .trim();
}

// Extracts a room identifier from free-form text.
function extractRoomValue(value: string) {
  const trimmed = value.trim().replace(/[.?!]+$/g, "");

  const prefixedMatch = trimmed.match(
    /\broom\s*(?:is|=|:)?\s*([A-Za-z0-9-]{1,10})\b/i,
  );
  if (prefixedMatch?.[1]) {
    return prefixedMatch[1].trim();
  }

  if (/^[A-Za-z0-9-]{1,10}$/.test(trimmed)) {
    return trimmed;
  }

  return null;
}

// Parses common date formats into YYYY-MM-DD.
function parseDateValue(value: string) {
  const normalizedInput = normalizeDateInput(value);
  const cleaned = normalizedInput.toLowerCase();
  const now = new Date();

  // handle relative weekday expressions like "next monday", "this friday", "monday"
  const weekdayMatch = cleaned.match(
    /^(?:\s*(this|next|coming)\s+)?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\s*$/i,
  );
  if (weekdayMatch) {
    const mod = (weekdayMatch[1] ?? "").toLowerCase();
    const dayName = weekdayMatch[2].toLowerCase();
    const weekdayMap: Record<string, number> = {
      sunday: 0,
      monday: 1,
      tuesday: 2,
      wednesday: 3,
      thursday: 4,
      friday: 5,
      saturday: 6,
    };
    const target = weekdayMap[dayName];
    const today = now.getDay();
    let delta = (target - today + 7) % 7;
    if (mod === "next" || mod === "coming") {
      delta = delta === 0 ? 7 : delta + 7;
    }
    const d = new Date(now);
    d.setDate(d.getDate() + delta);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  if (cleaned === "today") {
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  }
  if (cleaned === "tomorrow") {
    const d = new Date(now);
    d.setDate(d.getDate() + 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(cleaned)) return cleaned;

  const slashNoYearMatch = cleaned.match(/^(\d{1,2})\/(\d{1,2})$/);
  if (slashNoYearMatch) {
    const month = Number(slashNoYearMatch[1]);
    const day = Number(slashNoYearMatch[2]);
    const year = now.getFullYear();
    const candidate = new Date(year, month - 1, day);
    if (
      !Number.isNaN(candidate.getTime()) &&
      candidate.getFullYear() === year &&
      candidate.getMonth() === month - 1 &&
      candidate.getDate() === day
    ) {
      return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
    return null;
  }

  const slashMatch = cleaned.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (slashMatch) {
    const month = Number(slashMatch[1]);
    const day = Number(slashMatch[2]);
    const year = Number(slashMatch[3]);
    const candidate = new Date(year, month - 1, day);
    if (
      !Number.isNaN(candidate.getTime()) &&
      candidate.getFullYear() === year &&
      candidate.getMonth() === month - 1 &&
      candidate.getDate() === day
    ) {
      return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
    return null;
  }

  const monthNameMatch = cleaned.match(
    /^(january|february|march|april|may|june|july|august|september|october|november|december)\s+(\d{1,2})(?:\s*,\s*(\d{4}))?$/i,
  );
  if (monthNameMatch) {
    const monthMap: Record<string, number> = {
      january: 1,
      february: 2,
      march: 3,
      april: 4,
      may: 5,
      june: 6,
      july: 7,
      august: 8,
      september: 9,
      october: 10,
      november: 11,
      december: 12,
    };
    const month = monthMap[monthNameMatch[1].toLowerCase()];
    const day = Number(monthNameMatch[2]);
    const year = monthNameMatch[3]
      ? Number(monthNameMatch[3])
      : now.getFullYear();
    const candidate = new Date(year, month - 1, day);
    if (
      !Number.isNaN(candidate.getTime()) &&
      candidate.getFullYear() === year &&
      candidate.getMonth() === month - 1 &&
      candidate.getDate() === day
    ) {
      return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
    return null;
  }

  const parsed = new Date(normalizedInput);
  if (Number.isNaN(parsed.getTime())) return null;
  return `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, "0")}-${String(parsed.getDate()).padStart(2, "0")}`;
}

// Parses clock time strings such as 2 PM or 14:30.
function parseTimeValue(value: string) {
  const match = value
    .trim()
    .toLowerCase()
    .match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/);
  if (!match) return null;

  let hour = Number(match[1]);
  const minute = Number(match[2] ?? "0");
  const ampm = match[3];

  if (minute < 0 || minute > 59 || hour < 0 || hour > 23) return null;
  if (ampm) {
    if (hour < 1 || hour > 12) return null;
    if (ampm === "pm" && hour !== 12) hour += 12;
    if (ampm === "am" && hour === 12) hour = 0;
  }
  return { hour, minute };
}

// Combines parsed date and time into an ISO timestamp.
function combineDateAndTime(date: string, time: string) {
  const parsed = parseTimeValue(time);
  if (!parsed) return null;
  const [y, m, d] = date.split("-").map(Number);
  const dt = new Date(y, m - 1, d, parsed.hour, parsed.minute, 0, 0);
  if (Number.isNaN(dt.getTime())) return null;
  return dt.toISOString();
}

// Extracts appointment draft fields from a user message.
function parseAppointmentFromText(message: string): AppointmentDraft {
  const result: AppointmentDraft = {};
  const lower = message.toLowerCase();

  const segments = message
    .split(/[;\n]/)
    .map((part) => part.trim())
    .filter(Boolean);

  for (const segment of segments) {
    const separatorIndex =
      segment.indexOf(":") >= 0 ? segment.indexOf(":") : segment.indexOf("=");
    if (separatorIndex < 0) continue;

    const rawKey = segment.slice(0, separatorIndex).trim();
    const rawValue = segment.slice(separatorIndex + 1).trim();
    const key = normalizeKey(rawKey);
    if (!key || !rawValue) continue;

    if (key === "location_type") {
      result.location_type = rawValue.toLowerCase().includes("external")
        ? "EXTERNAL"
        : "INTERNAL";
      continue;
    }

    if (key === "reminder_minutes_before") {
      const reminder = Number(rawValue);
      if (Number.isFinite(reminder)) {
        result.reminder_minutes_before = Math.max(0, Math.floor(reminder));
      }
      continue;
    }

    result[key] = rawValue;
  }

  if (!result.contact_email) {
    const emailMatch = message.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
    if (emailMatch?.[0]) result.contact_email = emailMatch[0];
  }

  if (!result.location_type) {
    if (lower.includes("external") || lower.includes("outside")) {
      result.location_type = "EXTERNAL";
    } else if (lower.includes("internal")) {
      result.location_type = "INTERNAL";
    }
  }

  if (!result.patient_name) {
    const patientMatch = message.match(
      /(?:for\s+patient\s*:?|patient\s*:?|for\s+)([A-Za-z][A-Za-z.'-]*(?:\s+[A-Za-z][A-Za-z.'-]*){1,2})(?=\s+(?:today|tomorrow|on|at|in|this|next|coming|sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b|[;,]|$)/i,
    );
    if (patientMatch?.[1]) result.patient_name = patientMatch[1].trim();

    if (!result.patient_name) {
      const leadingNameMatch = message.match(
        /^\s*([A-Za-z][A-Za-z.'-]*(?:\s+[A-Za-z][A-Za-z.'-]*){1,3})(?=\s+(?:today|tomorrow|on|at|in|this|next|coming|sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b)/i,
      );

      const candidate = leadingNameMatch?.[1]?.trim() ?? "";
      if (candidate) {
        const candidateTokens = candidate.toLowerCase().split(/\s+/);
        const disallowedTokens = new Set([
          "appointment",
          "appointments",
          "create",
          "book",
          "schedule",
          "make",
          "setup",
          "set",
          "up",
          "for",
          "patient",
          "reason",
          "room",
          "email",
          "show",
          "view",
          "get",
          "info",
          "information",
          "details",
        ]);

        const hasDisallowedToken = candidateTokens.some((token) =>
          disallowedTokens.has(token),
        );

        if (!hasDisallowedToken) {
          result.patient_name = candidate;
        }
      }
    }
  }

  if (!result.reason) {
    const reasonMatch = message.match(/(?:reason\s*(?:is|:)?\s*)([^;,.\n]+)/i);
    if (reasonMatch?.[1]) {
      result.reason = normalizeReasonForDraft(reasonMatch[1].trim());
    } else {
      const found =
        resolvePresetReason(message) ??
        KNOWN_REASONS.find((item) => lower.includes(item.toLowerCase()));
      if (found) result.reason = found;
    }
  }

  if (!result.date) {
    if (/\btoday\b/i.test(message)) {
      result.date = "today";
    } else if (/\btomorrow\b/i.test(message)) {
      result.date = "tomorrow";
    } else {
      const weekdayMatch = message.match(
        /\b(?:(this|next|coming)\s+)?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/i,
      );
      if (weekdayMatch?.[0]) {
        const iso = parseDateValue(weekdayMatch[0]);
        if (iso) {
          result.date = iso;
        }
      }

      const isoDateMatch = message.match(/\b(\d{4}-\d{2}-\d{2})\b/);
      if (isoDateMatch?.[1]) {
        result.date = isoDateMatch[1];
      } else {
        const slashDateMatch = message.match(/\b(\d{1,2}\/\d{1,2}\/\d{4})\b/);
        if (slashDateMatch?.[1]) {
          result.date = slashDateMatch[1];
        } else {
          const longDateMatch = message.match(
            /\b(?:on\s+)?((?:january|february|march|april|may|june|july|august|september|october|november|december)\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s+\d{4})?)\b/i,
          );
          if (longDateMatch?.[1]) {
            result.date = longDateMatch[1];
          }
        }
      }
    }
  }

  if (!result.start || !result.end) {
    const rangeMatch = message.match(
      /(?:from\s+)?(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)\s*(?:-|to|until)\s*(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)/i,
    );
    if (rangeMatch?.[1] && !result.start) result.start = rangeMatch[1].trim();
    if (rangeMatch?.[2] && !result.end) result.end = rangeMatch[2].trim();
  }

  if (!result.start) {
    const atMatch = message.match(/\bat\s+(\d{1,2}(?::\d{2})?\s*(?:am|pm))/i);
    if (atMatch?.[1]) result.start = atMatch[1].trim();
  }

  // Fallback: match a standalone time like "1 PM" or "3:30 AM" with no "at" prefix
  if (!result.start) {
    const standaloneTimeMatch = message.match(
      /\b(\d{1,2}(?::\d{2})?\s*(?:am|pm))\b/i,
    );
    if (standaloneTimeMatch?.[1]) result.start = standaloneTimeMatch[1].trim();
  }

  if (!result.room) {
    const parsedRoom = extractRoomValue(message);
    if (parsedRoom) result.room = parsedRoom;
  }

  if (!result.external_address) {
    const addressMatch = message.match(/\baddress\s*(?:is|:)?\s*([^;\n]+)/i);
    if (addressMatch?.[1]) result.external_address = addressMatch[1].trim();
  }

  if (!result.transportation_pickup_at) {
    const pickupMatch = message.match(
      /\bpickup(?:\s+at)?\s+(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)/i,
    );
    if (pickupMatch?.[1]) {
      result.transportation_pickup_at = pickupMatch[1].trim();
    }
  }

  if (!result.transportation_notes) {
    const notesMatch = message.match(
      /\btransport(?:ation)?(?:\s+notes?)?\s*(?:is|:)?\s*([^;\n]+)/i,
    );
    if (notesMatch?.[1]) result.transportation_notes = notesMatch[1].trim();
  }

  return result;
}

// Returns which appointment draft fields are still missing.
function getMissingDraftFields(draft: AppointmentDraft): DraftFieldKey[] {
  const missing: DraftFieldKey[] = [];
  const patientName = draft.patient_name?.trim() ?? "";
  const contactEmail = draft.contact_email?.trim() ?? "";
  const reason = draft.reason?.trim() ?? "";
  const dateValue = draft.date ? parseDateValue(draft.date) : null;
  const hasValidStartTimeInput = Boolean(
    draft.start && parseTimeValue(draft.start),
  );
  const locationType =
    draft.location_type ?? (draft.external_address ? "EXTERNAL" : "INTERNAL");
  const room = draft.room?.trim() ?? "";
  const externalAddress = draft.external_address?.trim() ?? "";
  const transportationNotes = draft.transportation_notes?.trim() ?? "";
  const hasValidPickupTimeInput = Boolean(
    draft.transportation_pickup_at &&
    parseTimeValue(draft.transportation_pickup_at),
  );

  if (!patientName) missing.push("patient_name");
  if (!contactEmail) missing.push("contact_email");
  if (!reason) missing.push("reason");
  if (!dateValue) missing.push("date");
  if (!hasValidStartTimeInput) missing.push("start");
  if (locationType === "INTERNAL" && !room) missing.push("room");
  if (locationType === "EXTERNAL" && !externalAddress)
    missing.push("external_address");
  if (locationType === "EXTERNAL" && !transportationNotes)
    missing.push("transportation_notes");
  if (locationType === "EXTERNAL" && !hasValidPickupTimeInput)
    missing.push("transportation_pickup_at");

  return missing;
}

// Applies short follow-up corrections to a single draft field.
function applySingleFieldCorrection(
  userText: string,
  currentDraft: AppointmentDraft,
  parsedNow: AppointmentDraft,
) {
  const trimmed = userText.trim();
  if (!trimmed) return parsedNow;

  const hasParsedFields = Object.values(parsedNow).some(
    (value) => value !== undefined && value !== "",
  );
  if (hasParsedFields) return parsedNow;

  const missing = getMissingDraftFields(currentDraft);
  const hasPatientInDraft = Boolean(currentDraft.patient_name?.trim());
  const patientUnresolved =
    missing.includes("patient_name") || !hasPatientInDraft;
  const looksLikePersonName =
    /^[A-Za-z][A-Za-z.'-]*(?:\s+[A-Za-z][A-Za-z.'-]*){1,3}$/.test(trimmed);
  const locationType =
    currentDraft.location_type ??
    (currentDraft.external_address ? "EXTERNAL" : "INTERNAL");

  const updated: AppointmentDraft = { ...parsedNow };

  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/i.test(trimmed)) {
    updated.contact_email = trimmed;
    return updated;
  }

  if (/^(internal|external)$/i.test(trimmed)) {
    updated.location_type = /^external$/i.test(trimmed)
      ? "EXTERNAL"
      : "INTERNAL";
    return updated;
  }

  if (parseDateValue(trimmed)) {
    updated.date = trimmed;
    return updated;
  }

  if (parseTimeValue(trimmed)) {
    if (
      missing.includes("transportation_pickup_at") &&
      locationType === "EXTERNAL"
    ) {
      updated.transportation_pickup_at = trimmed;
      return updated;
    }

    if (missing.includes("start") || !currentDraft.start) {
      updated.start = trimmed;
      return updated;
    }
  }

  const knownReason = resolvePresetReason(trimmed);
  if (knownReason && (missing.includes("reason") || !currentDraft.reason)) {
    updated.reason = knownReason;
    return updated;
  }

  const parsedRoom = extractRoomValue(trimmed);
  if (parsedRoom && locationType === "INTERNAL") {
    if (missing.includes("room") || !currentDraft.room) {
      updated.room = parsedRoom;
      return updated;
    }
  }

  const knownReasonLoose = resolvePresetReason(trimmed);

  if (!knownReasonLoose && looksLikePersonName && patientUnresolved) {
    return updated;
  }

  if (knownReasonLoose || missing.includes("reason")) {
    updated.reason = knownReasonLoose ?? normalizeReasonForDraft(trimmed);
    return updated;
  }

  if (locationType === "EXTERNAL") {
    if (missing.includes("external_address")) {
      updated.external_address = trimmed;
      return updated;
    }
    if (missing.includes("transportation_notes")) {
      updated.transportation_notes = trimmed;
      return updated;
    }
  }

  if (missing.length === 1) {
    const [onlyMissing] = missing;
    switch (onlyMissing) {
      case "contact_email":
        updated.contact_email = trimmed;
        return updated;
      case "reason":
        if (looksLikePersonName && patientUnresolved) {
          return updated;
        }
        updated.reason = normalizeReasonForDraft(trimmed);
        return updated;
      case "date":
        if (parseDateValue(trimmed)) updated.date = trimmed;
        return updated;
      case "start":
        if (parseTimeValue(trimmed)) updated.start = trimmed;
        return updated;
      case "room":
        updated.room = trimmed;
        return updated;
      case "external_address":
        updated.external_address = trimmed;
        return updated;
      case "transportation_notes":
        updated.transportation_notes = trimmed;
        return updated;
      case "transportation_pickup_at":
        if (parseTimeValue(trimmed)) updated.transportation_pickup_at = trimmed;
        return updated;
      default:
        return updated;
    }
  }

  return updated;
}

// Detects when a short message is likely a patient name.
function extractBarePatientNameCandidate(
  userText: string,
  currentDraft: AppointmentDraft,
  parsedNow: AppointmentDraft,
) {
  const trimmed = userText.trim();
  if (!trimmed) return null;

  const hasParsedFields = Object.values(parsedNow).some(
    (value) => value !== undefined && value !== "",
  );
  if (hasParsedFields) return null;

  if (!/^[A-Za-z][A-Za-z.'-]*(?:\s+[A-Za-z][A-Za-z.'-]*){1,3}$/.test(trimmed)) {
    return null;
  }

  const normalized = trimmed.toLowerCase();
  const matchesKnownReason = Boolean(resolvePresetReason(normalized));
  if (matchesKnownReason) return null;

  const missing = getMissingDraftFields(currentDraft);
  if (!missing.includes("patient_name") && !currentDraft.patient_name) {
    return null;
  }

  return trimmed;
}

// Maps draft field keys to user-friendly labels.
function getAppointmentFieldLabel(field: AppointmentDraftKey) {
  const labels: Record<AppointmentDraftKey, string> = {
    patient_name: "patient name",
    contact_email: "email",
    reason: "reason",
    date: "date",
    start: "start time",
    end: "end time",
    location_type: "location type",
    room: "room",
    external_address: "address",
    transportation_notes: "transportation notes",
    transportation_pickup_at: "pickup time",
    reminder_minutes_before: "reminder minutes",
  };
  return labels[field];
}

// Builds a summary of draft changes for the assistant reply.
function buildCorrectionNotice(
  previousDraft: AppointmentDraft | null,
  nextDraft: AppointmentDraft,
) {
  if (!previousDraft) return null;

  const orderedFields: AppointmentDraftKey[] = [
    "patient_name",
    "contact_email",
    "reason",
    "date",
    "start",
    "end",
    "location_type",
    "room",
    "external_address",
    "transportation_notes",
    "transportation_pickup_at",
    "reminder_minutes_before",
  ];

  const updates = orderedFields
    .map((field) => {
      const nextValue = nextDraft[field];
      if (nextValue === undefined || nextValue === null || nextValue === "") {
        return null;
      }

      const previousValue = previousDraft[field];
      const previousNormalized = String(previousValue ?? "")
        .trim()
        .toLowerCase();
      const nextNormalized = String(nextValue).trim().toLowerCase();
      if (previousNormalized === nextNormalized) {
        return null;
      }

      return {
        field,
        value: String(nextValue).trim(),
      };
    })
    .filter((item): item is { field: AppointmentDraftKey; value: string } =>
      Boolean(item),
    );

  if (updates.length === 0) return null;

  if (updates.length === 1) {
    return `Updated ${getAppointmentFieldLabel(updates[0].field)} to ${updates[0].value}.`;
  }

  const summary = updates
    .map(
      (update) => `${getAppointmentFieldLabel(update.field)}: ${update.value}`,
    )
    .join("; ");
  return `Updated details: ${summary}.`;
}

// Normalizes names for case-insensitive matching.
function normalizeName(value: string) {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

// Normalizes names for token-based matching.
function normalizeNameForTokenMatch(value: string) {
  return normalizeName(value).replace(/[^a-z0-9\s'-]/g, "");
}

// Splits normalized names into searchable tokens.
function tokenizeName(value: string) {
  return normalizeNameForTokenMatch(value)
    .split(" ")
    .map((token) => token.trim())
    .filter(Boolean);
}

// Finds exact and partial patient matches for a name query.
function findPatientMatches(patients: PatientRecord[], requestedName: string) {
  const query = normalizeNameForTokenMatch(sanitizePatientName(requestedName));
  if (!query) {
    return {
      exact: null as PatientRecord | null,
      partial: [] as PatientRecord[],
    };
  }

  const exact = patients.find(
    (patient) => normalizeNameForTokenMatch(patient.full_name) === query,
  );

  if (exact) {
    return {
      exact,
      partial: [] as PatientRecord[],
    };
  }

  const queryTokens = tokenizeName(query);
  const partial = patients.filter((patient) => {
    const candidate = normalizeNameForTokenMatch(patient.full_name);
    if (candidate.includes(query) || query.includes(candidate)) {
      return true;
    }

    if (queryTokens.length === 0) return false;

    const candidateTokens = tokenizeName(candidate);
    return queryTokens.every((token) =>
      candidateTokens.some(
        (candidateToken) =>
          candidateToken.includes(token) || token.includes(candidateToken),
      ),
    );
  });

  return {
    exact: null,
    partial,
  };
}

// Strips prompt words and punctuation from patient names.
function sanitizePatientName(value: string) {
  return value
    .trim()
    .replace(/^["'`]+|[.,!?;:"'`]+$/g, "")
    .replace(/^(?:tell\s+me\s+about)\s+/i, "")
    .replace(/^(?:for|on|about)\s+/i, "")
    .replace(
      /^(?:patient\s+)?(?:info|information|details|profile)\s+(?:for|on|about)\s+/i,
      "",
    )
    .replace(/^(?:patient\s+)/i, "")
    .trim();
}

// Formats optional patient fields with a safe fallback.
function formatPatientField(value: string | null | undefined) {
  if (!value) return "N/A";
  const cleaned = value.trim();
  return cleaned || "N/A";
}

// Formats accessibility needs whether plain text or JSON.
function formatAccessibilityNeeds(value: unknown) {
  if (!value) return "N/A";
  if (typeof value === "string") return value.trim() || "N/A";

  try {
    const serialized = JSON.stringify(value);
    return serialized === "{}" ? "N/A" : serialized;
  } catch {
    return "N/A";
  }
}

// Extracts a patient name from patient-info requests.
function extractPatientNameForInfoRequest(message: string) {
  const patterns = [
    /(?:patient\s*(?:info|information|details|profile)\s*(?:for|on|about)?\s*)([A-Za-z][A-Za-z.'-]*(?:\s+[A-Za-z][A-Za-z.'-]*){1,3})/i,
    /(?:show|give|view|pull|get)\s+(?:me\s+)?(?:the\s+)?(?:patient\s+)?(?:info|information|details|profile)\s*(?:for|on|about)?\s*([A-Za-z][A-Za-z.'-]*(?:\s+[A-Za-z][A-Za-z.'-]*){1,3})/i,
    /(?:tell\s+me\s+about)\s+(?:patient\s+)?([A-Za-z][A-Za-z.'-]*(?:\s+[A-Za-z][A-Za-z.'-]*){1,3})/i,
    /(?:for|on|about)\s+patient\s+([A-Za-z][A-Za-z.'-]*(?:\s+[A-Za-z][A-Za-z.'-]*){1,3})/i,
    /patient\s+([A-Za-z][A-Za-z.'-]*(?:\s+[A-Za-z][A-Za-z.'-]*){1,3})/i,
  ];

  for (const pattern of patterns) {
    const match = message.match(pattern);
    if (match?.[1]) return sanitizePatientName(match[1]);
  }

  return "";
}

// Detects whether a message asks for patient information.
function isPatientInfoRequest(message: string) {
  const lowered = message.toLowerCase();
  const tellMeAboutIntent = /\btell\s+me\s+about\b/i.test(message);
  const naturalPatientInfoIntent =
    /\b(?:want|need|would\s+like|can\s+you|please)?\b[^.?!\n]{0,80}\b(?:see|show|view|get|check|look\s+up|pull|find)\b[^.?!\n]{0,80}\bpatient\b[^.?!\n]{0,80}\b(?:info|information|details|profile|record|records)\b/i.test(
      message,
    ) ||
    /\bpatient\b[^.?!\n]{0,80}\b(?:info|information|details|profile|record|records)\b/i.test(
      message,
    );
  const hasPatientWord = lowered.includes("patient");
  const hasInfoWord =
    lowered.includes("info") ||
    lowered.includes("information") ||
    lowered.includes("details") ||
    lowered.includes("profile") ||
    lowered.includes("medication") ||
    lowered.includes("allerg") ||
    lowered.includes("condition") ||
    lowered.includes("history") ||
    lowered.includes("dob") ||
    lowered.includes("date of birth") ||
    lowered.includes("contact");

  if (tellMeAboutIntent) {
    return true;
  }

  if (naturalPatientInfoIntent) {
    return true;
  }

  return hasPatientWord && hasInfoWord;
}

// Loads patients accessible to the current user.
async function fetchAccessiblePatients(searchValue: string) {
  const query = new URLSearchParams({
    limit: "50",
    offset: "0",
    search: searchValue,
  });

  const response = await fetch(`${API_BASE}/api/patients?${query.toString()}`, {
    credentials: "include",
  });

  const data = (await response.json().catch(() => ({}))) as {
    error?: string;
    patients?: PatientRecord[];
  };

  if (!response.ok) {
    throw new Error(data.error ?? "Failed to load patients");
  }

  return Array.isArray(data.patients) ? data.patients : [];
}

// Loads appointments accessible to the current user.
async function fetchAccessibleAppointments(searchValue: string) {
  const query = new URLSearchParams({
    limit: "50",
    offset: "0",
    search: searchValue,
  });

  const response = await fetch(
    `${API_BASE}/api/appointments?${query.toString()}`,
    {
      credentials: "include",
    },
  );

  const data = (await response.json().catch(() => ({}))) as {
    error?: string;
    appointments?: AppointmentRecord[];
  };

  if (!response.ok) {
    throw new Error(data.error ?? "Failed to load appointments");
  }

  return Array.isArray(data.appointments) ? data.appointments : [];
}

// Formats upcoming appointment details for chat output.
function formatUpcomingAppointments(appointments: AppointmentRecord[]) {
  if (appointments.length === 0) {
    return "Upcoming Appointments: None";
  }

  const lines = appointments.map((appointment) => {
    const start = new Date(appointment.start_at).toLocaleString();
    const end = new Date(appointment.end_at).toLocaleString();
    const location =
      appointment.location_type === "INTERNAL"
        ? `Room ${appointment.room ?? "N/A"}`
        : (appointment.external_address ?? "External location");

    return [
      `- Date: ${start} to ${end} (${appointment.status})`,
      `  Reason: ${formatPatientField(appointment.reason)}`,
      `  Location: ${location}`,
    ].join("\n");
  });

  return ["Upcoming Appointments:", ...lines].join("\n");
}

// Selects the nearest upcoming appointments for a patient.
function selectClosestUpcomingAppointments(
  appointments: AppointmentRecord[],
  patientId: string,
  limit = 3,
) {
  const now = Date.now();

  return appointments
    .filter(
      (appointment) =>
        appointment.patient_id === patientId &&
        (appointment.status === "UPCOMING" ||
          appointment.status === "COMING_SOON") &&
        !Number.isNaN(new Date(appointment.start_at).getTime()),
    )
    .sort(
      (a, b) => new Date(a.start_at).getTime() - new Date(b.start_at).getTime(),
    )
    .filter((appointment) => new Date(appointment.start_at).getTime() >= now)
    .slice(0, limit);
}

// Builds the full patient information response text.
function formatPatientInfo(
  patient: PatientRecord,
  upcomingAppointments: AppointmentRecord[],
) {
  const dob = patient.date_of_birth
    ? new Date(patient.date_of_birth).toLocaleDateString()
    : "N/A";

  const details = [
    `Patient: ${patient.full_name}`,
    `DOB: ${dob}`,
    `Accessibility Needs: ${formatAccessibilityNeeds(patient.accessibility_needs)}`,
    `Medications: ${formatPatientField(patient.medications)}`,
    `Allergies: ${formatPatientField(patient.allergies)}`,
    `Health Conditions: ${formatPatientField(patient.health_conditions)}`,
    `Health History: ${formatPatientField(patient.health_history)}`,
    `Contact Info: ${formatPatientField(patient.contact_info)}`,
    formatUpcomingAppointments(upcomingAppointments),
  ];

  return details.join("\n");
}

// Resolves a typed name to a single patient when possible.
async function resolvePatientByName(name: string) {
  let patients: PatientRecord[] = [];
  try {
    patients = await fetchAccessiblePatients(sanitizePatientName(name));
    if (patients.length === 0) {
      patients = await fetchAccessiblePatients("");
    }
  } catch (error) {
    return {
      matched: null,
      ambiguity: [] as PatientRecord[],
      lookupFailed: true,
      lookupError:
        error instanceof Error ? error.message : "Failed to load patients",
    };
  }

  const query = sanitizePatientName(name);
  if (!normalizeName(query)) {
    return {
      matched: null,
      ambiguity: [] as PatientRecord[],
      lookupFailed: false,
      lookupError: null as string | null,
    };
  }

  const { exact, partial } = findPatientMatches(patients, query);
  if (exact) {
    return {
      matched: exact,
      ambiguity: [] as PatientRecord[],
      lookupFailed: false,
      lookupError: null as string | null,
    };
  }

  if (partial.length === 1) {
    return {
      matched: partial[0],
      ambiguity: [] as PatientRecord[],
      lookupFailed: false,
      lookupError: null as string | null,
    };
  }

  return {
    matched: null,
    ambiguity: partial.slice(0, 5),
    lookupFailed: false,
    lookupError: null as string | null,
  };
}

// Main BeeSafe assistant chat page component.
export default function AssistantPage() {
  const generatorRef = useRef<TextGenerator | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      role: "assistant",
      text: "Hi! I’m your BeeSafe assistant. I can help you create and manage appointments, and look up patient information. Just type your request or use the microphone button to speak. How can I assist you today?",
    },
  ]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const [userRole, setUserRole] = useState<UserClaims["role"] | null>(null);
  const [appointmentDraft, setAppointmentDraft] =
    useState<AppointmentDraft | null>(null);
  const [pendingAppointment, setPendingAppointment] = useState<{
    payload: AppointmentPayload;
    draft: AppointmentDraft;
  } | null>(null);

  useEffect(() => {
    async function loadCurrentUser() {
      try {
        const response = await fetch(`${API_BASE}/api/me`, {
          credentials: "include",
        });

        const data = (await response.json().catch(() => ({}))) as {
          user?: { role?: UserClaims["role"] };
        };

        if (!response.ok) {
          setUserRole(null);
          return;
        }

        setUserRole(data.user?.role ?? null);
      } catch {
        setUserRole(null);
      }
    }

    loadCurrentUser();
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    try {
      el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    } catch {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages, loading]);

  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // ignore cleanup stop errors
        }
      }
    };
  }, []);

  // Starts or stops speech recognition for message input.
  function handleSpeechToText() {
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

    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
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
        setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
      }
    };

    recognition.onerror = () => {
      setError("Could not capture speech from microphone.");
      setListening(false);
    };

    recognition.onend = () => {
      setListening(false);
    };

    recognitionRef.current = recognition;
    setError(null);
    setListening(true);
    recognition.start();
  }

  // Sends a finalized appointment payload to the backend.
  async function createAppointment(
    payload: AppointmentPayload,
    draft: AppointmentDraft,
  ) {
    const res = await fetch(`${API_BASE}/api/appointments`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setAppointmentDraft(draft);
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          text: `Could not create appointment: ${data?.error ?? "unknown error"}`,
        },
      ]);
      return true;
    }

    setPendingAppointment(null);
    setAppointmentDraft(null);
    const appointmentId = data?.appointment?.id
      ? ` (${data.appointment.id})`
      : "";
    const emailSuffix = data?.manage_link_email_sent
      ? " Contact email notification was sent."
      : " Contact email notification could not be sent.";

    setMessages((prev) => [
      ...prev,
      {
        role: "assistant",
        text: `Appointment created successfully${appointmentId}.${emailSuffix}`,
      },
    ]);
    return true;
  }

  // Handles appointment intent parsing, draft updates, and confirmation flow.
  async function tryHandleAppointmentMessage(userText: string) {
    const isConfirmIntent =
      /\b(confirm|yes|y|approve|go ahead|create it|submit)\b/i.test(userText);
    const isCancelIntent =
      /\b(cancel|no|stop|don't create|do not create|never mind)\b/i.test(
        userText,
      );

    if (pendingAppointment && isConfirmIntent) {
      return createAppointment(
        pendingAppointment.payload,
        pendingAppointment.draft,
      );
    }

    if (pendingAppointment && isCancelIntent) {
      setPendingAppointment(null);
      setAppointmentDraft(null);
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          text: "Appointment creation cancelled.",
        },
      ]);
      return true;
    }

    if (appointmentDraft && isCancelIntent) {
      setPendingAppointment(null);
      setAppointmentDraft(null);
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          text: "Appointment draft cleared.",
        },
      ]);
      return true;
    }

    const isCreateIntent =
      /\b(create|book|schedule|make|set up)\b[^.?!\n]{0,80}\bappointment\b/i.test(
        userText,
      ) ||
      /\bappointment\b[^.?!\n]{0,80}\b(create|book|schedule|make|set up)\b/i.test(
        userText,
      );

    const parsedInitial = parseAppointmentFromText(userText);
    const parsedNow = appointmentDraft
      ? applySingleFieldCorrection(userText, appointmentDraft, parsedInitial)
      : parsedInitial;
    const { patient_name: parsedPatientName, ...parsedFieldsWithoutPatient } =
      parsedNow;
    const barePatientNameCandidate = appointmentDraft
      ? extractBarePatientNameCandidate(userText, appointmentDraft, parsedNow)
      : null;
    const requestedPatientName =
      barePatientNameCandidate ?? parsedPatientName?.trim() ?? "";

    const hasFields =
      Boolean(parsedPatientName) ||
      Object.values(parsedFieldsWithoutPatient).some(
        (value) => value !== undefined && value !== "",
      );

    if (
      !isCreateIntent &&
      !appointmentDraft &&
      !pendingAppointment &&
      !hasFields
    )
      return false;

    if (pendingAppointment) {
      setPendingAppointment(null);
    }

    const draft: AppointmentDraft = {
      ...(appointmentDraft ?? {}),
      ...parsedFieldsWithoutPatient,
      patient_name: appointmentDraft?.patient_name,
    };

    let patientName = draft.patient_name?.trim() ?? "";
    const contactEmail = draft.contact_email?.trim().toLowerCase() ?? "";
    const reason = draft.reason?.trim() ?? "";
    const dateValue = draft.date ? parseDateValue(draft.date) : null;
    const startAt =
      dateValue && draft.start
        ? combineDateAndTime(dateValue, draft.start)
        : null;
    let endAt =
      dateValue && draft.end ? combineDateAndTime(dateValue, draft.end) : null;

    if (!endAt && startAt) {
      const fallbackEnd = new Date(startAt);
      fallbackEnd.setHours(fallbackEnd.getHours() + 1);
      endAt = fallbackEnd.toISOString();
    }

    const locationType =
      draft.location_type ?? (draft.external_address ? "EXTERNAL" : "INTERNAL");
    const room = draft.room?.trim() ?? "";
    const externalAddress = draft.external_address?.trim() ?? "";
    const transportationNotes = draft.transportation_notes?.trim() ?? "";
    const pickupAt =
      dateValue && draft.transportation_pickup_at
        ? combineDateAndTime(dateValue, draft.transportation_pickup_at)
        : null;

    let patientId: string | null = null;
    let patientAmbiguity: PatientRecord[] = [];
    let patientLookupFailed = false;
    let patientLookupError: string | null = null;
    const previousPatientName = appointmentDraft?.patient_name?.trim() ?? "";
    const patientNameToResolve = requestedPatientName || patientName;
    if (patientNameToResolve) {
      const patientResolution =
        await resolvePatientByName(patientNameToResolve);
      patientId = patientResolution.matched?.id ?? null;
      patientAmbiguity = patientResolution.ambiguity;
      patientLookupFailed = patientResolution.lookupFailed;
      patientLookupError = patientResolution.lookupError;
      if (patientResolution.matched?.full_name) {
        patientName = patientResolution.matched.full_name;
        draft.patient_name = patientResolution.matched.full_name;
      }
    }

    if (
      !patientLookupFailed &&
      !patientId &&
      requestedPatientName &&
      previousPatientName &&
      previousPatientName.toLowerCase() !== requestedPatientName.toLowerCase()
    ) {
      const previousPatientResolution =
        await resolvePatientByName(previousPatientName);

      if (previousPatientResolution.matched?.full_name) {
        patientId = previousPatientResolution.matched.id;
        patientName = previousPatientResolution.matched.full_name;
        draft.patient_name = previousPatientResolution.matched.full_name;
      }
    }

    const correctionNotice = buildCorrectionNotice(appointmentDraft, draft);
    const withCorrectionNotice = (text: string) =>
      correctionNotice ? `${correctionNotice}\n${text}` : text;
    const hasValidStartTimeInput = Boolean(
      draft.start && parseTimeValue(draft.start),
    );
    const hasValidEndTimeInput = Boolean(
      draft.end && parseTimeValue(draft.end),
    );

    const missing: string[] = [];
    if (!patientName) {
      if (
        patientNameToResolve &&
        !patientLookupFailed &&
        patientAmbiguity.length === 0
      ) {
        missing.push("valid patient name from your patient list");
      } else {
        missing.push("patient");
      }
    }
    if (
      patientName &&
      !patientLookupFailed &&
      !patientId &&
      patientAmbiguity.length === 0
    ) {
      missing.push("valid patient name from your patient list");
    }
    if (!contactEmail) missing.push("email");
    if (!reason) missing.push("reason");
    if (!dateValue) missing.push("date (YYYY-MM-DD, today, or tomorrow)");
    if (!hasValidStartTimeInput) missing.push("start time (e.g. 2:30 PM)");
    if (!hasValidEndTimeInput && !hasValidStartTimeInput)
      missing.push("end time");
    if (locationType === "INTERNAL" && !room) missing.push("room");
    if (locationType === "EXTERNAL" && !externalAddress)
      missing.push("address");
    if (locationType === "EXTERNAL" && !transportationNotes) {
      missing.push("transportation notes");
    }
    if (locationType === "EXTERNAL" && !pickupAt) missing.push("pickup time");

    if (missing.length > 0) {
      setAppointmentDraft(draft);
      const missingLines = missing.map((field) => `- ${field}`).join("\n");
      const ambiguousHint =
        patientAmbiguity.length > 1
          ? ` I found multiple similar patients: ${patientAmbiguity
              .map((patient) => patient.full_name)
              .join(", ")}. Please give the full exact name.`
          : "";
      const lookupHint = patientLookupFailed
        ? ` I could not verify patient names right now because the patient lookup service is unavailable (${patientLookupError ?? "unknown error"}). Please make sure the backend API is running, then try again.`
        : "";
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          text: withCorrectionNotice(
            "I can create that appointment, but I still need:\n" +
              `${missingLines}\n\nExample: Schedule appointment for John Doe tomorrow at 2 PM in room 201, reason physical therapy, email john@example.com${ambiguousHint}${lookupHint}`,
          ),
        },
      ]);
      return true;
    }

    if (startAt && endAt && new Date(endAt) <= new Date(startAt)) {
      setAppointmentDraft(draft);
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          text: withCorrectionNotice("End time must be after start time."),
        },
      ]);
      return true;
    }

    if (startAt && new Date(startAt) < new Date()) {
      setAppointmentDraft(draft);
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          text: withCorrectionNotice(
            "Appointment date/time has already passed. Please provide a future date/time.",
          ),
        },
      ]);
      return true;
    }

    const payload: AppointmentPayload = {
      patient_id: patientId,
      patient_name: patientName,
      contact_email: contactEmail,
      reason,
      location_type: locationType,
      room: locationType === "INTERNAL" ? room : null,
      external_address: locationType === "EXTERNAL" ? externalAddress : null,
      transportation_required: locationType === "EXTERNAL",
      transportation_notes:
        locationType === "EXTERNAL" ? transportationNotes : null,
      transportation_pickup_at: locationType === "EXTERNAL" ? pickupAt : null,
      start_at: startAt,
      end_at: endAt,
      reminder_minutes_before: draft.reminder_minutes_before ?? 10,
    };
    setPendingAppointment({ payload, draft });
    setAppointmentDraft(draft);
    const details = [
      `Patient: ${patientName}`,
      `Reason: ${reason}`,
      `Date/Time: ${startAt ? new Date(startAt).toLocaleString() : "-"} to ${endAt ? new Date(endAt).toLocaleString() : "-"}`,
      locationType === "INTERNAL"
        ? `Location: Internal (Room ${room})`
        : `Location: External (${externalAddress})`,
      `Contact Email: ${contactEmail}`,
    ];
    if (locationType === "EXTERNAL") {
      details.push(
        `Transportation Notes: ${transportationNotes}`,
        `Pickup: ${pickupAt ? new Date(pickupAt).toLocaleString() : "-"}`,
      );
    }
    setMessages((prev) => [
      ...prev,
      {
        role: "assistant",
        text: withCorrectionNotice(
          `Please confirm these appointment details:\n${details.join("\n")}\n\n` +
            'Reply "confirm" to create it or "cancel" to stop.',
        ),
      },
    ]);
    return true;
  }

  // Handles patient info lookup requests and response formatting.
  async function tryHandlePatientInfoMessage(userText: string) {
    if (!isPatientInfoRequest(userText)) return false;

    const requestedName = extractPatientNameForInfoRequest(userText);
    if (!requestedName) {
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          text: "Please include the patient full name. Example: show patient info for John Doe.",
        },
      ]);
      return true;
    }

    try {
      let patients = await fetchAccessiblePatients(requestedName);
      if (patients.length === 0) {
        patients = await fetchAccessiblePatients("");
      }
      const appointments = await fetchAccessibleAppointments(requestedName);

      const { exact, partial } = findPatientMatches(patients, requestedName);

      if (exact) {
        const upcomingAppointments = selectClosestUpcomingAppointments(
          appointments,
          exact.id,
        );

        setMessages((prev) => [
          ...prev,
          {
            role: "assistant",
            text: formatPatientInfo(exact, upcomingAppointments),
          },
        ]);
        return true;
      }

      if (partial.length === 1) {
        const upcomingAppointments = selectClosestUpcomingAppointments(
          appointments,
          partial[0].id,
        );

        setMessages((prev) => [
          ...prev,
          {
            role: "assistant",
            text: formatPatientInfo(partial[0], upcomingAppointments),
          },
        ]);
        return true;
      }

      if (partial.length > 1) {
        setMessages((prev) => [
          ...prev,
          {
            role: "assistant",
            text: `I found multiple ${
              userRole === "ADMIN" ? "patients" : "accessible patients"
            }: ${partial
              .slice(0, 5)
              .map((patient) => patient.full_name)
              .join(", ")}. Please provide the full exact name.`,
          },
        ]);
        return true;
      }

      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          text:
            userRole === "ADMIN"
              ? "I could not find that patient in your facility patient list."
              : "I could not find that patient in your accessible patient list. If you are not assigned to the patient, details cannot be shown.",
        },
      ]);
      return true;
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown error";
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          text: `Could not load patient information: ${message}`,
        },
      ]);
      return true;
    }
  }

  // Submits user input and routes it through assistant handlers.
  async function handleSend(e: FormEvent) {
    e.preventDefault();
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
    }
    const userText = input.trim();
    if (!userText || loading) return;

    const nextMessages: ChatMessage[] = [
      ...messages,
      { role: "user", text: userText },
    ];
    setMessages(nextMessages);
    setInput("");
    setLoading(true);
    setError(null);

    try {
      const patientInfoHandled = await tryHandlePatientInfoMessage(userText);
      if (patientInfoHandled) {
        return;
      }

      const appointmentHandled = await tryHandleAppointmentMessage(userText);
      if (appointmentHandled) {
        return;
      }

      if (!generatorRef.current) {
        const transformers =
          (await import("@huggingface/transformers")) as Record<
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
        generatorRef.current = generator as TextGenerator;
      }

      const history = messages
        .slice(-4)
        .map((m) => `${m.role === "user" ? "User" : "Assistant"}: ${m.text}`)
        .join("\n");

      const prompt = [
        "You are a concise, helpful assistant for BeeSafe.",
        "Answer clearly in 1-3 short sentences.",
        history ? `Conversation:\n${history}` : "",
        `User: ${userText}`,
        "Assistant:",
      ]
        .filter(Boolean)
        .join("\n\n");

      const output = (await generatorRef.current(prompt, {
        max_new_tokens: 80,
        temperature: 0.3,
      })) as Array<
        { generated_text?: string } | Array<{ generated_text?: string }>
      >;

      const first = output[0];
      const firstItem = Array.isArray(first) ? first[0] : first;
      const generatedText =
        firstItem && "generated_text" in firstItem
          ? String(firstItem.generated_text ?? "").trim()
          : "";

      if (!generatedText) {
        throw new Error("Model returned an empty response");
      }

      setMessages((prev) => [
        ...prev,
        { role: "assistant", text: generatedText },
      ]);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown error";
      setError(message);
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          text: "Sorry, I couldn’t run the local model right now.",
        },
      ]);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="rounded-3xl bg-white p-6 shadow-xl ring-1 ring-black/5">
      <h1 className="text-xl font-extrabold text-slate-900">BeeSafe Bot</h1>
      <p className="mt-1 text-sm text-slate-500">
        Chat with the BeeSafe assistant
      </p>

      <div
        ref={containerRef}
        className="mt-6 rounded-lg border border-slate-200 bg-slate-50/40 p-4 h-96 overflow-y-auto"
      >
        {messages.map((msg, index) => (
          <div
            key={`${msg.role}-${index}`}
            className={`my-2 p-2 rounded-md ${
              msg.role === "user"
                ? "bg-blue-100 text-blue-900 ml-auto w-fit"
                : "bg-white text-slate-700 border border-slate-200 whitespace-pre-line"
            }`}
          >
            {msg.text}
          </div>
        ))}
        {loading ? (
          <div className="italic text-slate-500">Thinking...</div>
        ) : null}
      </div>

      <form onSubmit={handleSend} className="mt-4 flex gap-2">
        <input
          className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-200"
          placeholder="Type a message..."
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={loading}
        />
        <button
          type="submit"
          className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
          disabled={loading}
        >
          Send
        </button>
        <button
          type="button"
          onClick={handleSpeechToText}
          className={`inline-flex h-10 w-10 items-center justify-center rounded-lg border text-sm font-semibold transition disabled:opacity-60 ${
            listening
              ? "border-red-600 bg-red-600 text-white hover:bg-red-700"
              : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
          }`}
          disabled={loading}
          aria-label={listening ? "Stop listening" : "Start listening"}
          title={listening ? "Stop listening" : "Start listening"}
        >
          <Mic size={18} />
        </button>
      </form>

      {error ? (
        <p className="mt-3 text-sm text-red-700">Error: {error}</p>
      ) : null}
    </div>
  );
}
