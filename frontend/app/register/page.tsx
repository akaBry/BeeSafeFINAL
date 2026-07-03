"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Eye, EyeOff } from "lucide-react";

type RegisterPayload = {
  facilityName: string;
  licenseId: string;
  firstName: string;
  lastName: string;
  email: string;
  password: string;
};

type FacilityOption = {
  facilityName: string;
  licenseId: string;
};

const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:4000";

export default function RegisterPage() {
  const router = useRouter();

  const [facilityName, setFacilityName] = useState("");
  const [licenseId, setLicenseId] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const [isSubmitting, setIsSubmitting] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [facilityOptions, setFacilityOptions] = useState<FacilityOption[]>([]);
  const [isLoadingFacilities, setIsLoadingFacilities] = useState(false);
  const [selectedFacilityKey, setSelectedFacilityKey] = useState("");

  const passwordsMatch = useMemo(
    () => password.length > 0 && password === confirmPassword,
    [password, confirmPassword],
  );

  // Password Requirements
  const passwordRules = [
    { label: "At least 8 characters", test: (p: string) => p.length >= 8 },
    { label: "1 uppercase letter", test: (p: string) => /[A-Z]/.test(p) },
    { label: "1 lowercase letter", test: (p: string) => /[a-z]/.test(p) },
    { label: "1 number", test: (p: string) => /\d/.test(p) },
    {
      label: "1 special character",
      test: (p: string) => /[^A-Za-z0-9]/.test(p),
    },
  ];

  const ruleResults = passwordRules.map((r) => ({
    ...r,
    ok: r.test(password),
  }));
  const passwordOk = ruleResults.every((r) => r.ok);

  const loadFacilities = useCallback(async () => {
    try {
      setIsLoadingFacilities(true);
      const res = await fetch("/api/check-license/facilities");
      if (!res.ok) return;

      const data = (await res.json().catch(() => ({}))) as {
        facilities?: FacilityOption[];
      };
      setFacilityOptions(data.facilities ?? []);
    } catch {
      setFacilityOptions([]);
    } finally {
      setIsLoadingFacilities(false);
    }
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!facilityName.trim()) return setError("Facility name is required.");
    if (!licenseId.trim()) return setError("License ID is required.");
    if (!firstName.trim()) return setError("First name is required.");
    if (!lastName.trim()) return setError("Last name is required.");
    if (!email.trim()) return setError("Email is required.");
    if (!password) return setError("Password is required.");
    if (!passwordsMatch) return setError("Passwords do not match.");
    if (!passwordOk)
      return setError("Password does not meet the requirements.");

    const payload: RegisterPayload = {
      facilityName: facilityName.trim(),
      licenseId: licenseId.trim(),
      firstName: firstName.trim(),
      lastName: lastName.trim(),
      email: email.trim(),
      password,
    };

    try {
      setIsSubmitting(true);

      const res = await fetch(`${API_BASE}/api/auth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(payload),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setError(data?.error ?? "Registration failed.");
        return;
      }

      const verifyFlag = data?.verification_email_sent ? "1" : "0";
      router.push(`/login?checkEmail=${verifyFlag}`);
    } catch {
      setError("Could not connect to the server.");
    } finally {
      setIsSubmitting(false);
    }
  }

  useEffect(() => {
    if (facilityOptions.length > 0 || isLoadingFacilities) return;
    loadFacilities();
  }, [facilityOptions.length, isLoadingFacilities, loadFacilities]);

  return (
    <main className="min-h-screen bg-slate-100 px-6 py-12">
      <div className="mx-auto grid w-full max-w-5xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl md:grid-cols-2">
        <section className="hidden bg-blue-700 p-10 text-slate-100 md:block">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-blue-300">
            BeeSafe Onboarding
          </p>
          <h1 className="mt-4 text-3xl font-semibold leading-tight">
            Create your facility administrator account
          </h1>
          <p className="mt-4 text-sm text-slate-300">
            Verify your facility license and activate secure access to BeeSafe
            tools.
          </p>
        </section>

        <section className="p-8 sm:p-10">
          <h2 className="text-2xl font-semibold text-slate-900">
            Create account
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Register your facility administrator profile.
          </p>

          <form onSubmit={handleSubmit} className="mt-8 grid gap-4">
            <label className="grid gap-1.5">
              <span className="text-sm font-medium text-slate-700">
                Choose facility from registry
              </span>
              <select
                value={selectedFacilityKey}
                onChange={(e) => {
                  const key = e.target.value;
                  setSelectedFacilityKey(key);
                  if (!key) return;
                  const selected = facilityOptions.find(
                    (f) => `${f.facilityName}::${f.licenseId}` === key,
                  );
                  if (!selected) return;
                  setFacilityName(selected.facilityName);
                  setLicenseId(selected.licenseId);
                }}
                disabled={isLoadingFacilities}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 outline-none transition focus:border-blue-600 focus:ring-2 focus:ring-blue-200 disabled:cursor-not-allowed disabled:opacity-70"
              >
                <option value="">
                  {isLoadingFacilities
                    ? "Loading facilities..."
                    : "Select a facility (optional)"}
                </option>
                {facilityOptions.map((facility) => {
                  const key = `${facility.facilityName}::${facility.licenseId}`;
                  return (
                    <option key={key} value={key}>
                      {facility.facilityName} ({facility.licenseId})
                    </option>
                  );
                })}
              </select>
            </label>

            <label className="grid gap-1.5">
              <span className="text-sm font-medium text-slate-700">
                Facility name
              </span>
              <input
                value={facilityName}
                onChange={(e) => setFacilityName(e.target.value)}
                placeholder="Example Rehab Center"
                autoComplete="organization"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 outline-none transition focus:border-blue-600 focus:ring-2 focus:ring-blue-200"
              />
            </label>

            <label className="grid gap-1.5">
              <span className="text-sm font-medium text-slate-700">
                License ID
              </span>
              <input
                value={licenseId}
                onChange={(e) => {
                  setLicenseId(e.target.value);
                }}
                placeholder="License ID"
                autoComplete="off"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 outline-none transition focus:border-blue-600 focus:ring-2 focus:ring-blue-200"
              />
            </label>

            <label className="grid gap-1.5">
              <span className="text-sm font-medium text-slate-700">
                First Name
              </span>
              <input
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                placeholder="Jane"
                autoComplete="name"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 outline-none transition focus:border-blue-600 focus:ring-2 focus:ring-blue-200"
              />
            </label>

            <label className="grid gap-1.5">
              <span className="text-sm font-medium text-slate-700">
                Last Name
              </span>
              <input
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                placeholder="Doe"
                autoComplete="name"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 outline-none transition focus:border-blue-600 focus:ring-2 focus:ring-blue-200"
              />
            </label>

            <label className="grid gap-1.5">
              <span className="text-sm font-medium text-slate-700">Email</span>
              <input
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@facility.com"
                type="email"
                autoComplete="email"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 outline-none transition focus:border-blue-600 focus:ring-2 focus:ring-blue-200"
              />
            </label>

            <label className="grid gap-1.5">
              <span className="text-sm font-medium text-slate-700">
                Password
              </span>
              <div className="relative">
                <input
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="new-password"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 pr-10 text-slate-900 outline-none transition focus:border-blue-600 focus:ring-2 focus:ring-blue-200"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute inset-y-0 right-0 flex items-center px-3 text-gray-600 hover:text-slate-900 cursor-pointer"
                  aria-label={showPassword ? "Show password" : "Hide password"}
                >
                  {showPassword ? <Eye size={18} /> : <EyeOff size={18} />}
                </button>
              </div>
              <div className="mt-2 space-y-1">
                {ruleResults.map((r) => (
                  <div
                    key={r.label}
                    className={
                      r.ok
                        ? "text-xs text-emerald-700"
                        : "text-xs text-slate-500"
                    }
                  >
                    {r.ok ? "✓" : "•"} {r.label}
                  </div>
                ))}
              </div>
            </label>

            <label className="grid gap-1.5">
              <span className="text-sm font-medium text-slate-700">
                Confirm password
              </span>
              <div className="relative">
                <input
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Confirm password"
                  type={showConfirmPassword ? "text" : "password"}
                  autoComplete="new-password"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 pr-10 text-slate-900 outline-none transition focus:border-blue-600 focus:ring-2 focus:ring-blue-200"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword((v) => !v)}
                  className="absolute inset-y-0 right-0 flex items-center px-3 text-gray-600 hover:text-slate-900 cursor-pointer"
                  aria-label={
                    showConfirmPassword ? "Show password" : "Hide password"
                  }
                >
                  {showConfirmPassword ? (
                    <Eye size={18} />
                  ) : (
                    <EyeOff size={18} />
                  )}
                </button>
              </div>
            </label>

            {error && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-70"
            >
              {isSubmitting ? "Creating..." : "Create account"}
            </button>
          </form>

          <p className="mt-6 text-sm text-slate-600">
            Already have an account?{" "}
            <Link
              href="/login"
              className="font-semibold text-blue-700 hover:text-blue-800"
            >
              Log in
            </Link>
          </p>
        </section>
      </div>
    </main>
  );
}
