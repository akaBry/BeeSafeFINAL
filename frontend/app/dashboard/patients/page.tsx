"use client";

import { useEffect, useMemo, useState } from "react";
import {
  getCountries,
  getCountryCallingCode,
  type CountryCode,
} from "libphonenumber-js";

type Patient = {
  id: string;
  full_name: string;
  date_of_birth: string | null;
  accessibility_needs: unknown;
  medications: string | string[] | null;
  allergies: string | string[] | null;
  health_conditions: string | string[] | null;
  health_history: string | null;
  contact_info: string | null;
  caregiver_ids?: string[] | null;
  created_at?: string;
};

type UserClaims = {
  role: "ADMIN" | "NURSE" | "CAREGIVER";
};

type CaregiverOption = {
  id: string;
  full_name: string;
  role: "NURSE" | "CAREGIVER";
  status: "ACTIVE" | "INVITED";
};

type CountryOption = {
  iso: CountryCode;
  name: string;
  dialCode: string;
  flag: string;
};

const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:4000";

const PAGE_SIZE = 5;
const DEFAULT_COUNTRY_ISO: CountryCode = "US";

const accessibilityOptions = [
  "Select accessibility need",
  "Wheelchair Access",
  "Walker Assistance",
  "Cane Assistance",
  "Visual Assistance",
  "Hearing Assistance",
  "Transportation Assistance",
  "Interpreter Needed",
  "Mobility Support",
  "Bed Transfer Assistance",
  "Bathroom Assistance",
  "Other",
];

const medicationOptions = [
  "Select medication",
  "Pain Medication",
  "Blood Pressure Medication",
  "Diabetes Medication",
  "Antibiotics",
  "Antidepressants",
  "Anti-Anxiety Medication",
  "Insulin",
  "Asthma Medication",
  "Heart Medication",
  "Sleep Medication",
  "Other",
];

const allergyOptions = [
  "Select allergy",
  "None",
  "Peanuts",
  "Tree Nuts",
  "Shellfish",
  "Dairy",
  "Eggs",
  "Soy",
  "Wheat",
  "Latex",
  "Penicillin",
  "Other",
];

const healthConditionOptions = [
  "Select condition",
  "None",
  "Diabetes",
  "Hypertension",
  "Asthma",
  "Arthritis",
  "Anxiety",
  "Depression",
  "Panic Disorder",
  "Heart Disease",
  "Chronic Pain",
  "Other",
];

function toFlagEmoji(regionCode: string) {
  return String.fromCodePoint(
    ...regionCode
      .toUpperCase()
      .split("")
      .map((char) => 127397 + char.charCodeAt(0)),
  );
}

const COUNTRY_OPTIONS: CountryOption[] = (() => {
  const displayNames = new Intl.DisplayNames(["en"], { type: "region" });
  return getCountries()
    .map((iso) => ({
      iso,
      name: displayNames.of(iso) ?? iso,
      dialCode: `+${getCountryCallingCode(iso)}`,
      flag: toFlagEmoji(iso),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
})();

function formatAccessibilityNeeds(value: unknown) {
  if (!value) return "—";
  if (typeof value === "string") return value;

  if (typeof value === "object" && value !== null && "notes" in value) {
    const notes = (value as { notes?: unknown }).notes;
    if (typeof notes === "string" && notes.trim()) return notes;
  }

  try {
    return JSON.stringify(value);
  } catch {
    return "—";
  }
}

function parseAccessibilityNeedsToInput(value: unknown) {
  if (!value) return "";
  if (typeof value === "string") return value;

  if (typeof value === "object" && value !== null && "notes" in value) {
    const notes = (value as { notes?: unknown }).notes;
    if (typeof notes === "string") return notes;
  }

  return "";
}

function parsePostgresTextArrayLiteral(value: string): string[] | null {
  const trimmed = value.trim();
  if (!trimmed.startsWith("{") || !trimmed.endsWith("}")) return null;

  const inner = trimmed.slice(1, -1);
  if (!inner.trim()) return [];

  const entries: string[] = [];
  let current = "";
  let inQuotes = false;
  let escaping = false;

  for (const char of inner) {
    if (escaping) {
      current += char;
      escaping = false;
      continue;
    }

    if (char === "\\") {
      escaping = true;
      continue;
    }

    if (char === '"') {
      inQuotes = !inQuotes;
      continue;
    }

    if (char === "," && !inQuotes) {
      entries.push(current.trim());
      current = "";
      continue;
    }

    current += char;
  }

  entries.push(current.trim());

  return entries
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

function normalizePatientListField(
  value: string | string[] | null | undefined,
) {
  if (Array.isArray(value)) {
    return value.map((entry) => entry.trim()).filter(Boolean);
  }

  if (typeof value !== "string") return [];
  const trimmed = value.trim();
  if (!trimmed) return [];

  const pgArray = parsePostgresTextArrayLiteral(trimmed);
  if (pgArray) return pgArray;

  return trimmed
    .split(/[,\n;]+/)
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function formatPatientListField(value: string | string[] | null | undefined) {
  const entries = normalizePatientListField(value);
  return entries.length ? entries.join(", ") : "--";
}

function normalizeCaregiverIds(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .filter((entry): entry is string => typeof entry === "string")
      .map((entry) => entry.trim())
      .filter(Boolean);
  }

  if (typeof value === "string") {
    const parsed = parsePostgresTextArrayLiteral(value);
    if (parsed) return parsed;
  }

  return [];
}

const accessibilityCheckboxOptions = accessibilityOptions.filter(
  (o) => o !== "Select accessibility need",
);
const medicationCheckboxOptions = medicationOptions.filter(
  (o) => o !== "Select medication",
);
const allergyCheckboxOptions = allergyOptions.filter(
  (o) => o !== "Select allergy",
);
const healthConditionCheckboxOptions = healthConditionOptions.filter(
  (o) => o !== "Select condition",
);

function buildJoinedFieldFromCheckboxes(
  selected: string[],
  otherLabel: string,
  otherDetail: string,
) {
  if (selected.length === 0) return null;
  const parts = selected.filter((s) => s !== otherLabel);
  if (selected.includes(otherLabel)) {
    const customParts = otherDetail
      .split(/\n+/)
      .map((entry) => entry.trim())
      .filter(Boolean);
    if (customParts.length > 0) {
      parts.push(...customParts);
    } else {
      parts.push(otherLabel);
    }
  }
  return parts.length ? parts.join(", ") : null;
}

function parseFieldToCheckboxes(
  raw: string,
  optionList: string[],
  otherLabel: string,
) {
  if (!raw.trim()) return { selected: [] as string[], otherDetail: "" };
  const choices = new Set(optionList.filter((o) => o !== otherLabel));
  const tokens = raw
    .split(/[,\n;]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  const selected: string[] = [];
  const customParts: string[] = [];
  for (const t of tokens) {
    if (t === otherLabel) {
      selected.push(otherLabel);
    } else if (choices.has(t)) {
      selected.push(t);
    } else {
      customParts.push(t);
    }
  }
  let otherDetail = "";
  if (customParts.length) {
    if (!selected.includes(otherLabel)) selected.push(otherLabel);
    otherDetail = customParts.join("\n");
  }
  return { selected: [...new Set(selected)], otherDetail };
}

type CheckboxMultiFieldProps = {
  label: string;
  options: string[];
  selected: string[];
  onChange: (next: string[]) => void;
  otherLabel: string;
  otherDetail: string;
  onOtherDetailChange: (value: string) => void;
  otherPlaceholder: string;
  noneExclusive?: string;
};

function CheckboxMultiField({
  label,
  options,
  selected,
  onChange,
  otherLabel,
  otherDetail,
  onOtherDetailChange,
  otherPlaceholder,
  noneExclusive,
}: CheckboxMultiFieldProps) {
  function toggle(option: string, checked: boolean) {
    if (noneExclusive && option === noneExclusive) {
      onChange(checked ? [noneExclusive] : []);
      return;
    }
    let next = selected.filter((x) => x !== noneExclusive);
    if (checked) {
      if (!next.includes(option)) next = [...next, option];
    } else {
      next = next.filter((x) => x !== option);
      if (option === otherLabel) onOtherDetailChange("");
    }
    onChange(next);
  }

  return (
    <div>
      <label className="mb-2 block text-sm text-slate-600">{label}</label>
      <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/50 p-3">
        {options.map((option) => (
          <label
            key={option}
            className="flex cursor-pointer items-center gap-2 text-sm text-slate-800"
          >
            <input
              type="checkbox"
              checked={selected.includes(option)}
              onChange={(e) => toggle(option, e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 bg-white"
            />
            <span>{option}</span>
          </label>
        ))}
      </div>
      {selected.includes(otherLabel) && (
        <div className="mt-2 space-y-2">
          {(otherDetail ? otherDetail.split("\n") : [""]).map(
            (entry, index, allEntries) => (
              <div
                key={`${otherLabel}-${index}`}
                className="flex items-center gap-2"
              >
                <input
                  type="text"
                  placeholder={otherPlaceholder}
                  value={entry}
                  onChange={(e) => {
                    const next = [...allEntries];
                    next[index] = e.target.value;
                    onOtherDetailChange(next.join("\n"));
                  }}
                  className="w-full rounded-lg border border-slate-300 bg-white px-4 py-2 text-slate-900 placeholder-slate-500 outline-none"
                />
                {allEntries.length > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      const next = allEntries.filter((_, idx) => idx !== index);
                      onOtherDetailChange(next.join("\n"));
                    }}
                    className="rounded-lg border border-slate-300 px-2 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Remove
                  </button>
                )}
              </div>
            ),
          )}
          <button
            type="button"
            onClick={() => {
              const next = otherDetail ? otherDetail.split("\n") : [""];
              next.push("");
              onOtherDetailChange(next.join("\n"));
            }}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            + Add another
          </button>
        </div>
      )}
    </div>
  );
}

export default function PatientsPage() {
  const [patients, setPatients] = useState<Patient[]>([]);
  const [selectedPatient, setSelectedPatient] = useState<Patient | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pageNotice, setPageNotice] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [totalPatients, setTotalPatients] = useState(0);

  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [dob, setDob] = useState("");

  const [accessibilitySelected, setAccessibilitySelected] = useState<string[]>(
    [],
  );
  const [accessibilityOtherDetail, setAccessibilityOtherDetail] = useState("");

  const [medicationsSelected, setMedicationsSelected] = useState<string[]>([]);
  const [medicationsOtherDetail, setMedicationsOtherDetail] = useState("");

  const [allergiesSelected, setAllergiesSelected] = useState<string[]>([]);
  const [allergiesOtherDetail, setAllergiesOtherDetail] = useState("");

  const [healthConditionsSelected, setHealthConditionsSelected] = useState<
    string[]
  >([]);
  const [healthConditionsOtherDetail, setHealthConditionsOtherDetail] =
    useState("");

  const [healthHistory, setHealthHistory] = useState("");
  const [addPhoneCountryIso, setAddPhoneCountryIso] =
    useState<CountryCode>(DEFAULT_COUNTRY_ISO);
  const [addPhoneNumber, setAddPhoneNumber] = useState("");
  const [selectedCaregiverIds, setSelectedCaregiverIds] = useState<string[]>(
    [],
  );
  const [addCaregiverSearch, setAddCaregiverSearch] = useState("");
  const [addCaregiverRoleFilter, setAddCaregiverRoleFilter] = useState<
    "all" | "NURSE" | "CAREGIVER"
  >("all");
  const [addCaregiverSort, setAddCaregiverSort] = useState<
    "name_asc" | "name_desc" | "role_nurse_first" | "role_caregiver_first"
  >("name_asc");

  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [noteDraft, setNoteDraft] = useState("");
  const [userRole, setUserRole] = useState<UserClaims["role"] | null>(null);
  const [caregiverOptions, setCaregiverOptions] = useState<CaregiverOption[]>(
    [],
  );
  const [showAddPatientForm, setShowAddPatientForm] = useState(false);
  const [addPatientStep, setAddPatientStep] = useState<1 | 2 | 3 | 4>(1);

  const [isEditingPatient, setIsEditingPatient] = useState(false);
  const [editFullName, setEditFullName] = useState("");
  const [editDob, setEditDob] = useState("");

  const [editAccessibilitySelected, setEditAccessibilitySelected] = useState<
    string[]
  >([]);
  const [editAccessibilityOtherDetail, setEditAccessibilityOtherDetail] =
    useState("");

  const [editMedicationsSelected, setEditMedicationsSelected] = useState<
    string[]
  >([]);
  const [editMedicationsOtherDetail, setEditMedicationsOtherDetail] =
    useState("");

  const [editAllergiesSelected, setEditAllergiesSelected] = useState<string[]>(
    [],
  );
  const [editAllergiesOtherDetail, setEditAllergiesOtherDetail] = useState("");

  const [editHealthConditionsSelected, setEditHealthConditionsSelected] =
    useState<string[]>([]);
  const [editHealthConditionsOtherDetail, setEditHealthConditionsOtherDetail] =
    useState("");

  const [editHealthHistory, setEditHealthHistory] = useState("");
  const [editContactInfo, setEditContactInfo] = useState("");
  const [editCaregiverId, setEditCaregiverId] = useState("");
  const [savingPatient, setSavingPatient] = useState(false);

  const isAdmin = userRole === "ADMIN";
  const caregiverNameById = useMemo(
    () =>
      new Map(
        caregiverOptions.map((caregiver) => [
          caregiver.id,
          caregiver.full_name,
        ]),
      ),
    [caregiverOptions],
  );

  // Derived caregiver list for Add Patient (search + role filter + sort).
  const addPatientCaregiverList = useMemo(() => {
    const q = addCaregiverSearch.trim().toLowerCase();
    let list = caregiverOptions.filter((c) =>
      addCaregiverRoleFilter === "all"
        ? true
        : c.role === addCaregiverRoleFilter,
    );
    if (q) {
      list = list.filter((c) => c.full_name.toLowerCase().includes(q));
    }
    const sorted = [...list];
    sorted.sort((a, b) => {
      switch (addCaregiverSort) {
        case "name_desc":
          return b.full_name.localeCompare(a.full_name, undefined, {
            sensitivity: "base",
          });
        case "role_nurse_first":
          if (a.role !== b.role) return a.role === "NURSE" ? -1 : 1;
          return a.full_name.localeCompare(b.full_name, undefined, {
            sensitivity: "base",
          });
        case "role_caregiver_first":
          if (a.role !== b.role) return a.role === "CAREGIVER" ? -1 : 1;
          return a.full_name.localeCompare(b.full_name, undefined, {
            sensitivity: "base",
          });
        case "name_asc":
        default:
          return a.full_name.localeCompare(b.full_name, undefined, {
            sensitivity: "base",
          });
      }
    });
    return sorted;
  }, [
    caregiverOptions,
    addCaregiverSearch,
    addCaregiverRoleFilter,
    addCaregiverSort,
  ]);

  const totalPages = useMemo(() => {
    return Math.max(1, Math.ceil(totalPatients / PAGE_SIZE));
  }, [totalPatients]);

  // Clear caregiver picker controls when the add form closes/resets.
  function resetAddCaregiverPicker() {
    setAddCaregiverSearch("");
    setAddCaregiverRoleFilter("all");
    setAddCaregiverSort("name_asc");
  }

  function resetAddPatientForm() {
    setFirstName("");
    setLastName("");
    setDob("");
    setAccessibilitySelected([]);
    setAccessibilityOtherDetail("");
    setMedicationsSelected([]);
    setMedicationsOtherDetail("");
    setAllergiesSelected([]);
    setAllergiesOtherDetail("");
    setHealthConditionsSelected([]);
    setHealthConditionsOtherDetail("");
    setHealthHistory("");
    setAddPhoneCountryIso(DEFAULT_COUNTRY_ISO);
    setAddPhoneNumber("");
    setSelectedCaregiverIds([]);
    resetAddCaregiverPicker();
    setAddPatientStep(1);
  }

  function validateAddPatientStep(step: 1 | 2 | 3 | 4) {
    if (step === 1) {
      if (!firstName.trim() || !lastName.trim()) {
        setError("First and last name are required.");
        return false;
      }

      const alphaOnly = /^[A-Za-z]+$/;
      if (
        firstName.trim().length < 2 ||
        lastName.trim().length < 2 ||
        !alphaOnly.test(firstName.trim()) ||
        !alphaOnly.test(lastName.trim())
      ) {
        setError(
          "First and last name must be at least 2 letters and contain only alphabetic characters.",
        );
        return false;
      }

      if (!dob.trim()) {
        setError("Date of birth is required.");
        return false;
      }

      const dobDate = new Date(`${dob}T00:00:00`);
      if (Number.isNaN(dobDate.getTime())) {
        setError("Date of birth is invalid.");
        return false;
      }
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      if (dobDate >= today) {
        setError("Date of birth must be in the past.");
        return false;
      }

      if (!addPhoneNumber.trim()) {
        setError("Mobile number is required.");
        return false;
      }
    }

    if (
      step === 4 &&
      selectedCaregiverIds.filter((id) => id.trim().length > 0).length === 0
    ) {
      setError("Select at least one caregiver.");
      return false;
    }

    return true;
  }

  function startEditingPatient(patient: Patient) {
    setIsEditingPatient(true);
    setShowDeleteConfirm(false);

    setEditFullName(patient.full_name ?? "");
    setEditDob(patient.date_of_birth ?? "");

    const parsedAccessibility = parseAccessibilityNeedsToInput(
      patient.accessibility_needs,
    );
    const accParsed = parseFieldToCheckboxes(
      parsedAccessibility,
      accessibilityCheckboxOptions,
      "Other",
    );
    setEditAccessibilitySelected(accParsed.selected);
    setEditAccessibilityOtherDetail(accParsed.otherDetail);

    const medParsed = parseFieldToCheckboxes(
      normalizePatientListField(patient.medications).join(", "),
      medicationCheckboxOptions,
      "Other",
    );
    setEditMedicationsSelected(medParsed.selected);
    setEditMedicationsOtherDetail(medParsed.otherDetail);

    const allergyParsed = parseFieldToCheckboxes(
      normalizePatientListField(patient.allergies).join(", "),
      allergyCheckboxOptions,
      "Other",
    );
    setEditAllergiesSelected(allergyParsed.selected);
    setEditAllergiesOtherDetail(allergyParsed.otherDetail);

    const hcParsed = parseFieldToCheckboxes(
      normalizePatientListField(patient.health_conditions).join(", "),
      healthConditionCheckboxOptions,
      "Other",
    );
    setEditHealthConditionsSelected(hcParsed.selected);
    setEditHealthConditionsOtherDetail(hcParsed.otherDetail);

    setEditHealthHistory(patient.health_history ?? "");
    setEditContactInfo(patient.contact_info ?? "");
    setEditCaregiverId(normalizeCaregiverIds(patient.caregiver_ids)[0] ?? "");
  }

  function cancelEditingPatient() {
    setIsEditingPatient(false);
    setSavingPatient(false);
    if (selectedPatient) {
      startEditingPatient(selectedPatient);
      setIsEditingPatient(false);
    }
  }

  async function fetchPatients(pageNumber = page, searchValue = search) {
    setLoading(true);
    setError(null);

    try {
      const offset = (pageNumber - 1) * PAGE_SIZE;

      const query = new URLSearchParams({
        limit: String(PAGE_SIZE),
        offset: String(offset),
      });

      if (searchValue.trim()) {
        query.set("search", searchValue.trim());
      }

      const res = await fetch(`${API_BASE}/api/patients?${query.toString()}`, {
        method: "GET",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
        },
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        throw new Error(data?.error || "Failed to load patients");
      }

      const nextPatients = data.patients || [];
      setPatients(nextPatients);
      setTotalPatients(data.total || 0);

      setSelectedPatient((prev) => {
        if (!prev) return prev;
        const updated = nextPatients.find((p: Patient) => p.id === prev.id);
        return updated ?? prev;
      });
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Failed to load patients";
      setError(message);
    } finally {
      setLoading(false);
    }
  }

  async function fetchContext() {
    try {
      const meRes = await fetch(`${API_BASE}/api/me`, {
        credentials: "include",
      });
      if (!meRes.ok) return;

      const meData = (await meRes.json().catch(() => ({}))) as {
        user?: UserClaims;
      };
      const role = meData.user?.role ?? null;
      setUserRole(role);

      if (role === "ADMIN") {
        const caregiverRes = await fetch(`${API_BASE}/api/caregivers`, {
          credentials: "include",
        });
        if (caregiverRes.ok) {
          const caregiverData = (await caregiverRes
            .json()
            .catch(() => ({}))) as {
            caregivers?: CaregiverOption[];
          };
          setCaregiverOptions(
            (caregiverData.caregivers ?? []).filter(
              (c) => c.status === "ACTIVE",
            ),
          );
        }
      }
    } catch {
      setUserRole(null);
      setCaregiverOptions([]);
    }
  }

  async function handleDeletePatient(id: string) {
    setError(null);
    setPageNotice(null);

    const displayName =
      selectedPatient?.id === id ? selectedPatient.full_name : "Patient";

    const res = await fetch(`${API_BASE}/api/patients/${id}`, {
      method: "DELETE",
      credentials: "include",
    });

    if (!res.ok) {
      const data = await res.json().catch(() => null);
      setPageNotice({
        type: "error",
        message: data?.error || "Failed to delete patient",
      });
      return;
    }

    setPageNotice({
      type: "success",
      message: `Patient removed: ${displayName}.`,
    });
    setShowDeleteConfirm(false);

    if (selectedPatient?.id === id) {
      setSelectedPatient(null);
      setNoteDraft("");
      setIsEditingPatient(false);
    }

    const nextTotal = Math.max(0, totalPatients - 1);
    const nextTotalPages = Math.max(1, Math.ceil(nextTotal / PAGE_SIZE));
    const nextPage = Math.min(page, nextTotalPages);

    setPage(nextPage);
    await fetchPatients(nextPage, search);
  }

  async function handleAddPatient(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setPageNotice(null);

    if (
      !validateAddPatientStep(1) ||
      !validateAddPatientStep(2) ||
      !validateAddPatientStep(3) ||
      !validateAddPatientStep(4)
    ) {
      return;
    }

    setSubmitting(true);

    try {
      const finalAccessibility = buildJoinedFieldFromCheckboxes(
        accessibilitySelected,
        "Other",
        accessibilityOtherDetail,
      );

      const finalMedications = buildJoinedFieldFromCheckboxes(
        medicationsSelected,
        "Other",
        medicationsOtherDetail,
      );

      const finalAllergies = buildJoinedFieldFromCheckboxes(
        allergiesSelected,
        "Other",
        allergiesOtherDetail,
      );

      const finalHealthConditions = buildJoinedFieldFromCheckboxes(
        healthConditionsSelected,
        "Other",
        healthConditionsOtherDetail,
      );

      const parsedNeeds = finalAccessibility
        ? { notes: finalAccessibility }
        : null;
      const selectedCountry =
        COUNTRY_OPTIONS.find((option) => option.iso === addPhoneCountryIso) ??
        COUNTRY_OPTIONS.find((option) => option.iso === DEFAULT_COUNTRY_ISO) ??
        COUNTRY_OPTIONS[0];
      const formattedMobileNumber = addPhoneNumber.trim()
        ? `${selectedCountry.dialCode} ${addPhoneNumber.trim()}`
        : null;

      const res = await fetch(`${API_BASE}/api/patients`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          full_name: `${firstName.trim()} ${lastName.trim()}`.trim(),
          date_of_birth: dob || null,
          accessibility_needs: parsedNeeds,
          medications: finalMedications,
          allergies: finalAllergies,
          health_conditions: finalHealthConditions,
          health_history: healthHistory.trim() || null,
          contact_info: formattedMobileNumber,
          caregiver_ids: selectedCaregiverIds,
        }),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        throw new Error(data?.error || "Failed to create patient");
      }

      resetAddPatientForm();
      setShowAddPatientForm(false);

      setPage(1);
      await fetchPatients(1, search);

      if (data.patient) {
        setSelectedPatient(data.patient);
      }

      setPageNotice({
        type: "success",
        message: data.patient?.full_name
          ? `Patient added: ${data.patient.full_name}.`
          : "Patient added.",
      });
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Failed to create patient";
      setPageNotice({ type: "error", message });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSavePatientEdits() {
    if (!selectedPatient) return;

    setSavingPatient(true);
    setError(null);

    try {
      const finalAccessibility = buildJoinedFieldFromCheckboxes(
        editAccessibilitySelected,
        "Other",
        editAccessibilityOtherDetail,
      );

      const finalMedications = buildJoinedFieldFromCheckboxes(
        editMedicationsSelected,
        "Other",
        editMedicationsOtherDetail,
      );

      const finalAllergies = buildJoinedFieldFromCheckboxes(
        editAllergiesSelected,
        "Other",
        editAllergiesOtherDetail,
      );

      const finalHealthConditions = buildJoinedFieldFromCheckboxes(
        editHealthConditionsSelected,
        "Other",
        editHealthConditionsOtherDetail,
      );

      const parsedNeeds = finalAccessibility
        ? { notes: finalAccessibility }
        : null;

      if (isAdmin && !editCaregiverId) {
        throw new Error("Select a caregiver to transfer ownership.");
      }

      const res = await fetch(
        `${API_BASE}/api/patients/${selectedPatient.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            full_name: editFullName.trim(),
            date_of_birth: editDob || null,
            accessibility_needs: parsedNeeds,
            medications: finalMedications,
            allergies: finalAllergies,
            health_conditions: finalHealthConditions,
            health_history: editHealthHistory.trim() || null,
            contact_info: editContactInfo.trim() || null,
            caregiver_ids: isAdmin ? [editCaregiverId] : undefined,
          }),
        },
      );

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        throw new Error(data?.error || "Failed to update patient");
      }

      if (data.patient) {
        setSelectedPatient(data.patient);
        setPatients((prev) =>
          prev.map((p) => (p.id === data.patient.id ? data.patient : p)),
        );
      } else {
        await fetchPatients(page, search);
      }

      setIsEditingPatient(false);
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Failed to update patient";
      setError(message);
    } finally {
      setSavingPatient(false);
    }
  }
  function handleDownloadPatientRecord(patient: Patient) {
    const assignedCaregiverNames = normalizeCaregiverIds(patient.caregiver_ids)
      .map((caregiverId) => caregiverNameById.get(caregiverId))
      .filter((name): name is string => Boolean(name));

    const recordLines = [
      "BeeSafe Patient Record",
      "======================",
      `Name: ${patient.full_name || "--"}`,
      `Date of Birth: ${
        patient.date_of_birth
          ? new Date(patient.date_of_birth).toLocaleDateString()
          : "--"
      }`,
      `Accessibility Notes: ${formatAccessibilityNeeds(patient.accessibility_needs)}`,
      `Medications: ${formatPatientListField(patient.medications)}`,
      `Allergies: ${formatPatientListField(patient.allergies)}`,
      `Health Conditions: ${formatPatientListField(patient.health_conditions)}`,
      `Health Notes: ${patient.health_history || "--"}`,
      `Contact Info: ${patient.contact_info || "--"}`,
      `Assigned Caregiver: ${
        assignedCaregiverNames.length ? assignedCaregiverNames.join(", ") : "--"
      }`,
      `Medical Notes Draft: ${noteDraft.trim() || "--"}`,
      `Created At: ${
        patient.created_at
          ? new Date(patient.created_at).toLocaleString()
          : "--"
      }`,
    ];

    const blob = new Blob([recordLines.join("\n")], {
      type: "text/plain;charset=utf-8",
    });

    const url = URL.createObjectURL(blob);

    const safeName = patient.full_name
      .trim()
      .toLowerCase()
      .replace(/\s+/g, "-")
      .replace(/[^a-z0-9-]/g, "");

    const link = document.createElement("a");
    link.href = url;
    link.download = `${safeName || "patient-record"}.txt`;

    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  useEffect(() => {
    fetchContext();
  }, []);

  useEffect(() => {
    if (!pageNotice || pageNotice.type !== "success") return;
    const t = window.setTimeout(() => setPageNotice(null), 10000);
    return () => window.clearTimeout(t);
  }, [pageNotice]);

  useEffect(() => {
    // Keep list results in sync with both pagination and the active search term.
    // fetchPatients is intentionally not memoized; page/search are the actual triggers.
    fetchPatients(page, search);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, search]);

  useEffect(() => {
    if (selectedPatient && isEditingPatient) {
      startEditingPatient(selectedPatient);
    }
  }, [selectedPatient, isEditingPatient]);

  return (
    <div className="p-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">Patients</h1>
        </div>

        {isAdmin && (
          <button
            type="button"
            onClick={() => {
              setError(null);
              if (showAddPatientForm) {
                setShowAddPatientForm(false);
                setAddPatientStep(1);
                resetAddCaregiverPicker();
                return;
              }
              setShowAddPatientForm(true);
              setAddPatientStep(1);
            }}
            className="rounded-lg bg-blue-700 px-3 py-2 text-sm font-semibold text-white transition hover:bg-blue-800"
          >
            {showAddPatientForm ? "Close" : "Add Patient"}
          </button>
        )}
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

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div>
          <input
            type="text"
            placeholder="Search patients..."
            value={search}
            onChange={(e) => {
              const value = e.target.value;
              setSearch(value);
              setPage(1);
              fetchPatients(1, value);
            }}
            className="w-full max-w-md rounded-lg border border-slate-300 bg-white px-4 py-2 text-slate-900 placeholder-slate-500 outline-none"
          />

          <div className="mt-5">
            {loading && <p className="text-slate-700">Loading patients...</p>}
            {error && <p className="text-red-600">{error}</p>}

            {!loading &&
              patients.map((patient) => {
                const isSelected = selectedPatient?.id === patient.id;

                return (
                  <button
                    key={patient.id}
                    type="button"
                    onClick={() => {
                      setSelectedPatient(patient);
                      setIsEditingPatient(false);
                      setShowDeleteConfirm(false);
                    }}
                    className={`mb-3 w-full rounded-xl border p-4 text-left transition ${
                      isSelected
                        ? "border-blue-300 bg-blue-50 ring-2 ring-blue-200"
                        : "border-slate-200 bg-white hover:bg-blue-50"
                    }`}
                  >
                    <div className="text-base font-semibold text-slate-900">
                      {patient.full_name}
                    </div>

                    <div className="mt-1 text-sm text-slate-600">
                      DOB:{" "}
                      {patient.date_of_birth
                        ? new Date(patient.date_of_birth).toLocaleDateString()
                        : "—"}
                    </div>
                  </button>
                );
              })}

            {!loading && patients.length === 0 && (
              <p className="text-slate-600">No patients found.</p>
            )}

            {!loading && totalPages > 1 && (
              <div className="mt-4 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPage((prev) => Math.max(1, prev - 1))}
                  disabled={page === 1}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 disabled:opacity-50"
                >
                  Previous
                </button>

                <div className="text-sm text-slate-600">
                  Page {page} of {totalPages}
                </div>

                <button
                  type="button"
                  onClick={() =>
                    setPage((prev) => Math.min(totalPages, prev + 1))
                  }
                  disabled={page === totalPages}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 disabled:opacity-50"
                >
                  Next
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          {!selectedPatient ? (
            <div>
              <h2 className="text-lg font-semibold text-slate-900">
                Patient Details
              </h2>
              <p className="mt-3 text-slate-600">
                Click a patient to open their record.
              </p>
            </div>
          ) : (
            <div>
              <div className="flex items-start justify-between gap-3">
                <h2 className="text-lg font-semibold text-slate-900">
                  Patient Details
                </h2>

                <div className="flex gap-2">
                  {!isEditingPatient && (
                    <button
                      type="button"
                      onClick={() =>
                        handleDownloadPatientRecord(selectedPatient!)
                      }
                      className="rounded-lg border border-blue-300 px-4 py-2 text-sm font-medium text-blue-700 transition hover:bg-blue-50"
                    >
                      Download Record
                    </button>
                  )}

                  {isAdmin && !isEditingPatient && (
                    <button
                      type="button"
                      onClick={() => startEditingPatient(selectedPatient)}
                      className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
                    >
                      Edit Patient
                    </button>
                  )}
                </div>
              </div>

              {!isEditingPatient ? (
                <>
                  <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
                    <div className="text-sm text-slate-500">Name</div>
                    <div className="mt-1 text-lg font-semibold text-slate-900">
                      {selectedPatient.full_name}
                    </div>
                  </div>

                  <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
                    <div className="text-sm text-slate-500">Date of Birth</div>
                    <div className="mt-1 text-slate-900">
                      {selectedPatient.date_of_birth
                        ? new Date(
                            selectedPatient.date_of_birth,
                          ).toLocaleDateString()
                        : "--"}
                    </div>
                  </div>

                  <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
                    <div className="text-sm text-slate-500">
                      Accessibility Notes
                    </div>
                    <div className="mt-1 text-slate-900">
                      {formatAccessibilityNeeds(
                        selectedPatient.accessibility_needs,
                      )}
                    </div>
                  </div>

                  <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
                    <div className="text-sm text-slate-500">Medications</div>
                    <div className="mt-1 text-slate-900">
                      {formatPatientListField(selectedPatient.medications)}
                    </div>
                  </div>

                  <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
                    <div className="text-sm text-slate-500">Allergies</div>
                    <div className="mt-1 text-slate-900">
                      {formatPatientListField(selectedPatient.allergies)}
                    </div>
                  </div>

                  <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
                    <div className="text-sm text-slate-500">
                      Health Conditions
                    </div>
                    <div className="mt-1 text-slate-900">
                      {formatPatientListField(
                        selectedPatient.health_conditions,
                      )}
                    </div>
                  </div>

                  <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
                    <div className="text-sm text-slate-500">Health Notes</div>
                    <div className="mt-1 text-slate-900">
                      {selectedPatient.health_history || "--"}
                    </div>
                  </div>

                  <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
                    <div className="text-sm text-slate-500">Contact Info</div>
                    <div className="mt-1 text-slate-900">
                      {selectedPatient.contact_info || "--"}
                    </div>
                  </div>

                  {isAdmin && (
                    <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
                      <div className="text-sm text-slate-500">
                        Assigned Caregiver
                      </div>
                      <div className="mt-1 text-slate-900">
                        {(() => {
                          const assigned = normalizeCaregiverIds(
                            selectedPatient.caregiver_ids,
                          )
                            .map((caregiverId) =>
                              caregiverNameById.get(caregiverId),
                            )
                            .filter((name): name is string => Boolean(name));
                          return assigned.length ? assigned.join(", ") : "--";
                        })()}
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <div className="mt-4 space-y-3">
                  <div>
                    <label className="mb-1 block text-sm text-slate-600">
                      Full Name
                    </label>
                    <input
                      type="text"
                      value={editFullName}
                      onChange={(e) => setEditFullName(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-4 py-2 text-slate-900 outline-none"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-sm text-slate-600">
                      Date of Birth
                    </label>
                    <input
                      type="date"
                      value={editDob}
                      onChange={(e) => setEditDob(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-4 py-2 text-slate-900 outline-none"
                    />
                  </div>

                  <CheckboxMultiField
                    label="Accessibility Needs"
                    options={accessibilityCheckboxOptions}
                    selected={editAccessibilitySelected}
                    onChange={setEditAccessibilitySelected}
                    otherLabel="Other"
                    otherDetail={editAccessibilityOtherDetail}
                    onOtherDetailChange={setEditAccessibilityOtherDetail}
                    otherPlaceholder="Enter accessibility need"
                  />

                  <CheckboxMultiField
                    label="Medications"
                    options={medicationCheckboxOptions}
                    selected={editMedicationsSelected}
                    onChange={setEditMedicationsSelected}
                    otherLabel="Other"
                    otherDetail={editMedicationsOtherDetail}
                    onOtherDetailChange={setEditMedicationsOtherDetail}
                    otherPlaceholder="Enter medication"
                  />

                  <CheckboxMultiField
                    label="Allergies"
                    options={allergyCheckboxOptions}
                    selected={editAllergiesSelected}
                    onChange={setEditAllergiesSelected}
                    otherLabel="Other"
                    otherDetail={editAllergiesOtherDetail}
                    onOtherDetailChange={setEditAllergiesOtherDetail}
                    otherPlaceholder="Enter allergy"
                    noneExclusive="None"
                  />

                  <CheckboxMultiField
                    label="Health Conditions"
                    options={healthConditionCheckboxOptions}
                    selected={editHealthConditionsSelected}
                    onChange={setEditHealthConditionsSelected}
                    otherLabel="Other"
                    otherDetail={editHealthConditionsOtherDetail}
                    onOtherDetailChange={setEditHealthConditionsOtherDetail}
                    otherPlaceholder="Enter health condition"
                    noneExclusive="None"
                  />

                  {isAdmin && (
                    <div>
                      <label className="mb-1 block text-sm text-slate-600">
                        Transfer Ownership
                      </label>
                      <select
                        value={editCaregiverId}
                        onChange={(e) => setEditCaregiverId(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-4 py-2 text-slate-900 outline-none"
                      >
                        <option value="">Select caregiver</option>
                        {caregiverOptions.map((caregiver) => (
                          <option key={caregiver.id} value={caregiver.id}>
                            {caregiver.full_name}
                          </option>
                        ))}
                      </select>
                      <p className="mt-1 text-xs text-slate-500">
                        Saving will transfer this patient to the selected
                        caregiver.
                      </p>
                    </div>
                  )}

                  <div>
                    <label className="mb-1 block text-sm text-slate-600">
                      Health Notes
                    </label>
                    <textarea
                      value={editHealthHistory}
                      onChange={(e) => setEditHealthHistory(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-4 py-2 text-slate-900 outline-none"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-sm text-slate-600">
                      Contact Info
                    </label>
                    <input
                      type="text"
                      value={editContactInfo}
                      onChange={(e) => setEditContactInfo(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-4 py-2 text-slate-900 outline-none"
                    />
                  </div>

                  <div className="flex gap-2 pt-2">
                    <button
                      type="button"
                      onClick={handleSavePatientEdits}
                      disabled={savingPatient}
                      className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-blue-700 disabled:opacity-60"
                    >
                      {savingPatient ? "Saving..." : "Save Changes"}
                    </button>

                    <button
                      type="button"
                      onClick={cancelEditingPatient}
                      disabled={savingPatient}
                      className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-60"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              <div className="mt-6">
                <h3 className="text-base font-semibold text-slate-900">
                  Medical Notes
                </h3>

                <textarea
                  value={noteDraft}
                  onChange={(e) => setNoteDraft(e.target.value)}
                  placeholder="Add medical notes here..."
                  className="mt-3 min-h-[140px] w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-slate-900 placeholder-slate-500 outline-none"
                />

                <button
                  type="button"
                  disabled
                  className="mt-3 rounded-lg bg-slate-700 px-4 py-2 font-medium text-white opacity-70"
                >
                  Save Note
                </button>
              </div>

              {isAdmin && !isEditingPatient && (
                <div className="mt-8 border-t border-slate-200 pt-5">
                  <button
                    type="button"
                    onClick={() => setShowDeleteConfirm(true)}
                    className="rounded-lg border border-red-300 px-4 py-2 text-sm font-medium text-red-700 transition hover:bg-red-50"
                  >
                    Delete Patient
                  </button>

                  {showDeleteConfirm && selectedPatient && (
                    <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-4">
                      <p className="text-sm font-semibold text-red-800">
                        Delete {selectedPatient.full_name}?
                      </p>
                      <p className="mt-1 text-sm text-red-700">
                        This action cannot be undone.
                      </p>

                      <div className="mt-3 flex gap-2">
                        <button
                          type="button"
                          onClick={() => setShowDeleteConfirm(false)}
                          className="rounded-lg border border-slate-300 px-4 py-2 text-sm"
                        >
                          Cancel
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            handleDeletePatient(selectedPatient.id);
                          }}
                          className="rounded-lg bg-red-600 px-4 py-2 text-sm text-white"
                        >
                          Confirm Delete
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {isAdmin && showAddPatientForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 px-4 py-6">
          <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl">
            <h2 className="text-lg font-semibold text-slate-900">
              Add Patient
            </h2>

            <div className="mt-3 flex items-center gap-2">
              {([1, 2, 3, 4] as const).map((step) => (
                <div
                  key={step}
                  className={`h-2 flex-1 rounded-full ${
                    step <= addPatientStep ? "bg-blue-600" : "bg-slate-200"
                  }`}
                />
              ))}
            </div>
            <p className="mt-2 text-xs text-slate-500">
              Step {addPatientStep} of 4
            </p>
            <div className="mt-2 grid grid-cols-4 gap-2">
              {[
                { n: 1, label: "Basic Info" },
                { n: 2, label: "Meds & Conditions" },
                { n: 3, label: "Access & Allergies" },
                { n: 4, label: "Care Team" },
              ].map((step) => (
                <div
                  key={step.n}
                  className={`rounded-lg border px-2 py-1.5 text-center text-[11px] font-semibold ${
                    addPatientStep === step.n
                      ? "border-blue-300 bg-blue-50 text-blue-800"
                      : "border-slate-200 bg-slate-50 text-slate-600"
                  }`}
                >
                  {step.n}. {step.label}
                </div>
              ))}
            </div>

            <form onSubmit={handleAddPatient} className="mt-4 space-y-3">
              {addPatientStep === 1 && (
                <>
                  <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Basic Info
                  </div>
                  <input
                    type="text"
                    placeholder="First name"
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    required
                    className="w-full rounded-lg border border-slate-300 bg-white px-4 py-2 text-slate-900 placeholder-slate-500 outline-none"
                  />
                  <input
                    type="text"
                    placeholder="Last name"
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    required
                    className="w-full rounded-lg border border-slate-300 bg-white px-4 py-2 text-slate-900 placeholder-slate-500 outline-none"
                  />
                  <label className="block text-sm text-slate-600">
                    Date of Birth
                  </label>
                  <input
                    type="date"
                    value={dob}
                    onChange={(e) => setDob(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-4 py-2 text-slate-900 outline-none"
                  />
                  <label className="block text-sm text-slate-600">
                    Mobile Number
                  </label>
                  <div className="flex gap-2">
                    <select
                      value={addPhoneCountryIso}
                      onChange={(e) =>
                        setAddPhoneCountryIso(e.target.value as CountryCode)
                      }
                      className="w-52 rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 outline-none"
                    >
                      {COUNTRY_OPTIONS.map((option) => (
                        <option key={option.iso} value={option.iso}>
                          {option.flag} {option.name} ({option.dialCode})
                        </option>
                      ))}
                    </select>
                    <input
                      type="tel"
                      inputMode="tel"
                      value={addPhoneNumber}
                      onChange={(e) => setAddPhoneNumber(e.target.value)}
                      placeholder="(555) 123-4567"
                      className="w-full rounded-lg border border-slate-300 bg-white px-4 py-2 text-slate-900 placeholder-slate-500 outline-none"
                    />
                  </div>
                </>
              )}

              {addPatientStep === 2 && (
                <>
                  <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Medications & Health Conditions
                  </div>
                  <CheckboxMultiField
                    label="Medications"
                    options={medicationCheckboxOptions}
                    selected={medicationsSelected}
                    onChange={setMedicationsSelected}
                    otherLabel="Other"
                    otherDetail={medicationsOtherDetail}
                    onOtherDetailChange={setMedicationsOtherDetail}
                    otherPlaceholder="Enter medication"
                  />
                  <CheckboxMultiField
                    label="Health Conditions"
                    options={healthConditionCheckboxOptions}
                    selected={healthConditionsSelected}
                    onChange={setHealthConditionsSelected}
                    otherLabel="Other"
                    otherDetail={healthConditionsOtherDetail}
                    onOtherDetailChange={setHealthConditionsOtherDetail}
                    otherPlaceholder="Enter health condition"
                    noneExclusive="None"
                  />
                </>
              )}

              {addPatientStep === 3 && (
                <>
                  <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Accessibility Needs & Allergies
                  </div>
                  <CheckboxMultiField
                    label="Accessibility Needs"
                    options={accessibilityCheckboxOptions}
                    selected={accessibilitySelected}
                    onChange={setAccessibilitySelected}
                    otherLabel="Other"
                    otherDetail={accessibilityOtherDetail}
                    onOtherDetailChange={setAccessibilityOtherDetail}
                    otherPlaceholder="Enter accessibility need"
                  />
                  <CheckboxMultiField
                    label="Allergies"
                    options={allergyCheckboxOptions}
                    selected={allergiesSelected}
                    onChange={setAllergiesSelected}
                    otherLabel="Other"
                    otherDetail={allergiesOtherDetail}
                    onOtherDetailChange={setAllergiesOtherDetail}
                    otherPlaceholder="Enter allergy"
                    noneExclusive="None"
                  />
                  <label className="block text-sm text-slate-600">
                    Health Notes
                  </label>
                  <textarea
                    value={healthHistory}
                    onChange={(e) => setHealthHistory(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-4 py-2 text-slate-900 outline-none"
                  />
                </>
              )}

              {addPatientStep === 4 && (
                <>
                  <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Care Team
                  </div>
                  <div className="rounded-lg border border-slate-200 p-3">
                    <p className="text-sm font-medium text-slate-800">
                      Assign caregiver(s)
                    </p>
                    {/* Quick controls to narrow down required caregiver selection. */}
                    {caregiverOptions.length > 0 && (
                      <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end">
                        <label className="block min-w-0 flex-1 text-xs font-medium text-slate-600">
                          Search
                          <input
                            type="search"
                            value={addCaregiverSearch}
                            onChange={(e) =>
                              setAddCaregiverSearch(e.target.value)
                            }
                            placeholder="Filter by name…"
                            autoComplete="off"
                            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none placeholder:text-slate-400"
                          />
                        </label>
                        <label className="block text-xs font-medium text-slate-600 sm:w-36">
                          Role
                          <select
                            value={addCaregiverRoleFilter}
                            onChange={(e) =>
                              setAddCaregiverRoleFilter(
                                e.target.value as "all" | "NURSE" | "CAREGIVER",
                              )
                            }
                            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none"
                          >
                            <option value="all">All</option>
                            <option value="NURSE">Nurse</option>
                            <option value="CAREGIVER">Caregiver</option>
                          </select>
                        </label>
                        <label className="block text-xs font-medium text-slate-600 sm:min-w-44 sm:flex-1">
                          Sort
                          <select
                            value={addCaregiverSort}
                            onChange={(e) =>
                              setAddCaregiverSort(
                                e.target.value as
                                  | "name_asc"
                                  | "name_desc"
                                  | "role_nurse_first"
                                  | "role_caregiver_first",
                              )
                            }
                            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none"
                          >
                            <option value="name_asc">Name (A–Z)</option>
                            <option value="name_desc">Name (Z–A)</option>
                            <option value="role_nurse_first">
                              Role (nurses first)
                            </option>
                            <option value="role_caregiver_first">
                              Role (caregivers first)
                            </option>
                          </select>
                        </label>
                      </div>
                    )}
                    {caregiverOptions.length > 0 && (
                      <p className="mt-2 text-xs text-slate-500">
                        Showing {addPatientCaregiverList.length} of{" "}
                        {caregiverOptions.length}
                      </p>
                    )}
                    {/* Scrollable filtered results to keep long lists compact. */}
                    <div className="mt-2 max-h-56 space-y-2 overflow-y-auto pr-1">
                      {caregiverOptions.length === 0 ? (
                        <p className="text-xs text-slate-600">
                          No active caregivers found. Add caregivers first.
                        </p>
                      ) : addPatientCaregiverList.length === 0 ? (
                        <p className="text-xs text-slate-600">
                          No caregivers match your filters. Try adjusting search
                          or role.
                        </p>
                      ) : (
                        addPatientCaregiverList.map((caregiver) => (
                          <label
                            key={caregiver.id}
                            className="flex cursor-pointer items-center gap-2 rounded-md px-1 py-1 text-sm text-slate-800 hover:bg-slate-50"
                          >
                            <input
                              type="checkbox"
                              checked={selectedCaregiverIds.includes(
                                caregiver.id,
                              )}
                              onChange={(e) => {
                                setSelectedCaregiverIds((prev) => {
                                  if (e.target.checked)
                                    return [...prev, caregiver.id];
                                  return prev.filter(
                                    (id) => id !== caregiver.id,
                                  );
                                });
                                if (e.target.checked) {
                                  setError((prev) =>
                                    prev === "Select at least one caregiver."
                                      ? null
                                      : prev,
                                  );
                                }
                              }}
                              className="h-4 w-4 shrink-0 rounded border-slate-300 bg-white"
                            />
                            <span className="min-w-0 flex-1">
                              {caregiver.full_name}
                              <span className="ml-2 text-xs font-normal text-slate-500">
                                (
                                {caregiver.role === "NURSE"
                                  ? "Nurse"
                                  : "Caregiver"}
                                )
                              </span>
                            </span>
                          </label>
                        ))
                      )}
                    </div>
                  </div>
                </>
              )}

              {error && <p className="text-sm text-red-600">{error}</p>}

              <div className="mt-3 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowAddPatientForm(false);
                    setAddPatientStep(1);
                    resetAddCaregiverPicker();
                  }}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>

                <div className="flex items-center gap-2">
                  {addPatientStep > 1 && (
                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        setAddPatientStep((prev) =>
                          prev === 4 ? 3 : prev === 3 ? 2 : 1,
                        );
                      }}
                      className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Back
                    </button>
                  )}

                  {addPatientStep < 4 ? (
                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        if (validateAddPatientStep(addPatientStep)) {
                          setAddPatientStep((prev) =>
                            prev === 1 ? 2 : prev === 2 ? 3 : 4,
                          );
                        }
                      }}
                      className="rounded-lg bg-blue-700 px-3 py-2 text-sm font-semibold text-white"
                    >
                      Next
                    </button>
                  ) : (
                    <button
                      type="submit"
                      disabled={submitting}
                      className="rounded-lg bg-blue-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-60"
                    >
                      {submitting ? "Adding..." : "Add Patient"}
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
