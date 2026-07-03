"use client";

import { useEffect, useMemo, useState } from "react";
import {
  getCountries,
  getCountryCallingCode,
  type CountryCode,
} from "libphonenumber-js";

const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:4000";
const PROFILE_SYNC_EVENT = "beesafe:profile-updated";

type MeResponse = {
  ok: boolean;
  user?: {
    phone_e164?: string | null;
    sms_opt_in?: boolean;
  };
};

type CountryOption = {
  iso: CountryCode;
  name: string;
  dialCode: string;
  flag: string;
};

const DEFAULT_COUNTRY_ISO: CountryCode = "US";
const OTHER_COUNTRY_ISO = "OTHER" as const;

function toFlagEmoji(regionCode: string) {
  return String.fromCodePoint(
    ...regionCode
      .toUpperCase()
      .split("")
      .map((char) => 127397 + char.charCodeAt(0)),
  );
}

const COUNTRY_OPTIONS: CountryOption[] = (() => {
  // Build country options from libphonenumber metadata (no hardcoded list).
  const displayNames = new Intl.DisplayNames(["en"], { type: "region" });

  return getCountries()
    .map((iso) => {
      const name = displayNames.of(iso) ?? iso;
      const dialCode = `+${getCountryCallingCode(iso)}`;
      return {
        iso,
        name,
        dialCode,
        flag: toFlagEmoji(iso),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
})();

const DIAL_CODES = Array.from(
  new Set(COUNTRY_OPTIONS.map((option) => option.dialCode)),
).sort((a, b) => b.length - a.length);
// Sort by length so we match +971 before shorter prefixes like +9.

function splitPhoneE164(phone: string | null | undefined) {
  if (!phone) {
    return { countryCode: "+1", localNumber: "" };
  }

  const trimmed = phone.trim();
  if (!trimmed.startsWith("+")) {
    return { countryCode: "+1", localNumber: trimmed };
  }

  // Longest prefix first so +971 wins over +9, etc.
  const matchingCode = DIAL_CODES.find((code) => trimmed.startsWith(code));
  if (!matchingCode) {
    const fallbackMatch = trimmed.match(/^(\+\d{1,4})(.*)$/);
    if (!fallbackMatch) {
      return { countryCode: "+1", localNumber: trimmed };
    }

    return {
      countryCode: fallbackMatch[1],
      localNumber: fallbackMatch[2].trim(),
    };
  }

  const localNumber = trimmed.slice(matchingCode.length).trim();
  return { countryCode: matchingCode, localNumber };
}

function normalizeCountryCode(value: string) {
  // Keep only digits and force + prefix for consistent API payloads.
  const digitsOnly = value.replace(/[^\d]/g, "");
  return digitsOnly ? `+${digitsOnly}` : "";
}

function findCountryIsoFromDialCode(dialCode: string): CountryCode | null {
  // +1 is shared by many places; default this to US for initial load.
  if (dialCode === "+1") {
    return "US";
  }

  return COUNTRY_OPTIONS.find((option) => option.dialCode === dialCode)?.iso ?? null;
}

export default function SettingsPage() {
  const [selectedCountryIso, setSelectedCountryIso] = useState<
    CountryCode | typeof OTHER_COUNTRY_ISO
  >(DEFAULT_COUNTRY_ISO);
  const [customCountryCode, setCustomCountryCode] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [smsOptIn, setSmsOptIn] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const selectedCountry = useMemo(
    () =>
      COUNTRY_OPTIONS.find((option) => option.iso === selectedCountryIso) ??
      COUNTRY_OPTIONS.find((option) => option.iso === DEFAULT_COUNTRY_ISO) ??
      COUNTRY_OPTIONS[0],
    [selectedCountryIso],
  );

  useEffect(() => {
    // Load current saved SMS preferences and prefill the form.
    async function loadMe() {
      try {
        setLoading(true);
        const res = await fetch(`${API_BASE}/api/me`, {
          credentials: "include",
        });

        if (!res.ok) {
          setError("Could not load settings.");
          return;
        }

        const data = (await res.json()) as MeResponse;
        const parsedPhone = splitPhoneE164(data.user?.phone_e164);
        const matchedCountryIso = findCountryIsoFromDialCode(parsedPhone.countryCode);

        if (matchedCountryIso) {
          setSelectedCountryIso(matchedCountryIso);
          setCustomCountryCode("");
        } else {
          // Unknown code: keep it via "Other" so users don't lose data.
          setSelectedCountryIso(OTHER_COUNTRY_ISO);
          setCustomCountryCode(parsedPhone.countryCode);
        }

        setPhoneNumber(parsedPhone.localNumber);
        setSmsOptIn(Boolean(data.user?.sms_opt_in));
      } catch {
        setError("Could not connect to the server.");
      } finally {
        setLoading(false);
      }
    }

    loadMe();
  }, []);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    const dialCode =
      selectedCountryIso === OTHER_COUNTRY_ISO
        ? normalizeCountryCode(customCountryCode)
        : selectedCountry.dialCode;

    if (phoneNumber.trim() && !dialCode) {
      setError("Enter a valid country code (example: +1).");
      return;
    }

    try {
      setSaving(true);

      const res = await fetch(`${API_BASE}/api/auth/sms-preferences`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          phoneNumber: phoneNumber.trim() ? `${dialCode} ${phoneNumber.trim()}` : "",
          smsOptIn,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        confirmation_sms_sent?: boolean;
        confirmation_sms_error?: string | null;
      };

      if (!res.ok) {
        setError(data.error ?? "Could not save settings.");
        return;
      }

      if (smsOptIn && data.confirmation_sms_sent) {
        setSuccess("Saved. A confirmation text was sent to your phone.");
      } else if (smsOptIn && data.confirmation_sms_error) {
        setSuccess(
          "Saved, but confirmation SMS could not be sent right now. Check SMS provider setup.",
        );
      } else {
        setSuccess("Saved your SMS settings.");
      }

      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event(PROFILE_SYNC_EVENT));
      }
    } catch {
      setError("Could not connect to the server.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="rounded-3xl bg-white p-6 shadow-xl ring-1 ring-black/5">
      <h1 className="text-xl font-extrabold text-slate-900">Settings</h1>
      <p className="mt-1 text-sm text-slate-500">
        Manage phone and SMS reminders for appointment notifications.
      </p>

      {loading ? (
        <div className="mt-6 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">
          Loading settings...
        </div>
      ) : (
        <form onSubmit={onSubmit} className="mt-6 max-w-xl space-y-4">
          <label className="grid gap-1.5">
            <span className="text-sm font-medium text-slate-700">Phone number</span>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-[280px_1fr]">
              <select
                value={selectedCountryIso}
                onChange={(e) => {
                  const nextValue = e.target.value as CountryCode | typeof OTHER_COUNTRY_ISO;
                  setSelectedCountryIso(nextValue);
                  if (nextValue !== OTHER_COUNTRY_ISO) {
                    setCustomCountryCode("");
                  }
                }}
                className="rounded-lg border border-slate-300 px-3 py-2 text-slate-900 outline-none transition focus:border-blue-600 focus:ring-2 focus:ring-blue-200"
              >
                {COUNTRY_OPTIONS.map((option) => (
                  <option key={option.iso} value={option.iso}>
                    {option.flag} {option.name} ({option.dialCode})
                  </option>
                ))}
                <option value={OTHER_COUNTRY_ISO}>🌐 Other (enter code)</option>
              </select>
              <input
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                placeholder="555 123 4567"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 outline-none transition focus:border-blue-600 focus:ring-2 focus:ring-blue-200"
              />
            </div>
            {selectedCountryIso === OTHER_COUNTRY_ISO && (
              <input
                value={customCountryCode}
                onChange={(e) => setCustomCountryCode(e.target.value)}
                placeholder="+1"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 outline-none transition focus:border-blue-600 focus:ring-2 focus:ring-blue-200"
              />
            )}
            <span className="text-xs text-slate-500">
              Choose your country code, then enter your mobile number. If your country
              is not listed, choose Other and enter the code manually.
            </span>
          </label>

          <label className="flex items-start gap-3 rounded-lg border border-slate-200 p-3">
            <input
              type="checkbox"
              checked={smsOptIn}
              onChange={(e) => setSmsOptIn(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300"
            />
            <span className="text-sm text-slate-700">
              Enable SMS reminders for assigned patient appointments.
            </span>
          </label>

          {error && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
              {error}
            </div>
          )}

          {success && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
              {success}
            </div>
          )}

          <button
            type="submit"
            disabled={saving}
            className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white transition hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-70"
          >
            {saving ? "Saving..." : "Save settings"}
          </button>
        </form>
      )}
    </div>
  );
}
