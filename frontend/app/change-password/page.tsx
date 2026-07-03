"use client";

import { Suspense, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Eye, EyeOff } from "lucide-react";

const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:4000";

function ChangePasswordPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const resetToken = searchParams.get("token");

  const isResetMode = Boolean(resetToken?.trim());

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const passwordsMatch = useMemo(
    () => newPassword.length > 0 && newPassword === confirmPassword,
    [newPassword, confirmPassword],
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
    ok: r.test(newPassword),
  }));
  const passwordOk = ruleResults.every((r) => r.ok);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!newPassword) return setError("New password is required.");
    if (!passwordsMatch) return setError("New passwords do not match.");

    if (!isResetMode && !currentPassword) {
      return setError("Current password is required.");
    }

    try {
      setLoading(true);

      if (isResetMode) {
        const res = await fetch(`${API_BASE}/api/auth/reset-password`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token: resetToken, newPassword }),
        });

        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setError(
            data?.error ??
              "Could not reset password. The link may be expired or invalid.",
          );
          return;
        }

        router.push("/login");
        return;
      }

      const res = await fetch(`${API_BASE}/api/auth/change-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ currentPassword, newPassword }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(
          data?.error ??
            "Could not update password. Please check password requirements.",
        );
        return;
      }

      router.push("/dashboard");
    } catch {
      setError("Could not connect to the server.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen bg-slate-100 px-6 py-12">
      <div className="mx-auto grid w-full max-w-5xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl md:grid-cols-2">
        <section className="hidden bg-blue-700 p-10 text-slate-100 md:block">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-blue-300">
            BeeSafe Security
          </p>
          <h1 className="mt-4 text-3xl font-semibold leading-tight">
            {isResetMode ? "Reset password" : "Change password"}
          </h1>
          <p className="mt-4 text-sm text-slate-300">
            {isResetMode
              ? "Choose a new password for your account. Use the link from your email."
              : "Update your account password securely. If this is your first sign in, use your temporary password as your current password."}
          </p>
        </section>

        <section className="p-8 sm:p-10">
          <h2 className="text-2xl font-semibold text-slate-900">
            {isResetMode ? "Set new password" : "Update password"}
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            {isResetMode
              ? "Enter your new password below."
              : "Enter your current password, then choose a new one."}
          </p>

          <form onSubmit={onSubmit} className="mt-8 grid gap-4">
            {!isResetMode && (
              <label className="grid gap-1.5">
                <span className="text-sm font-medium text-slate-700">
                  Current password
                </span>
                <div className="relative">
                  <input
                    type={showCurrent ? "text" : "password"}
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 outline-none transition focus:border-blue-600 focus:ring-2 focus:ring-blue-200"
                  />
                  <button
                    type="button"
                    onClick={() => setShowCurrent((v) => !v)}
                    className="absolute inset-y-0 right-0 flex items-center px-3 text-gray-600 hover:text-slate-900 cursor-pointer"
                    aria-label={showCurrent ? "Hide password" : "Show password"}
                  >
                    {showCurrent ? <Eye size={18} /> : <EyeOff size={18} />}
                  </button>
                </div>
              </label>
            )}

            <label className="grid gap-1.5">
              <span className="text-sm font-medium text-slate-700">
                New password
              </span>
              <div className="relative">
                <input
                  type={showNew ? "text" : "password"}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 outline-none transition focus:border-blue-600 focus:ring-2 focus:ring-blue-200"
                />
                <button
                  type="button"
                  onClick={() => setShowNew((v) => !v)}
                  className="absolute inset-y-0 right-0 flex items-center px-3 text-gray-600 hover:text-slate-900 cursor-pointer"
                  aria-label={showNew ? "Hide password" : "Show password"}
                >
                  {showNew ? <Eye size={18} /> : <EyeOff size={18} />}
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
                Confirm new password
              </span>
              <div className="relative">
                <input
                  type={showConfirm ? "text" : "password"}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 outline-none transition focus:border-blue-600 focus:ring-2 focus:ring-blue-200"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirm((v) => !v)}
                  className="absolute inset-y-0 right-0 flex items-center px-3 text-gray-600 hover:text-slate-900 cursor-pointer"
                  aria-label={showConfirm ? "Hide password" : "Show password"}
                >
                  {showConfirm ? <Eye size={18} /> : <EyeOff size={18} />}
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
              disabled={loading || !passwordOk}
              className="w-full rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-70"
            >
              {loading
                ? isResetMode
                  ? "Resetting..."
                  : "Updating..."
                : isResetMode
                  ? "Reset password"
                  : "Update password"}
            </button>

            {isResetMode && (
              <p className="text-center text-sm text-slate-600">
                <Link
                  href="/login"
                  className="font-semibold text-blue-700 hover:text-blue-800"
                >
                  Back to sign in
                </Link>
              </p>
            )}
          </form>
        </section>
      </div>
    </main>
  );
}

function ChangePasswordPageWrapper() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-slate-100 px-6 py-12">
          <div className="mx-auto grid w-full max-w-5xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl md:grid-cols-2">
            <section className="hidden bg-blue-700 p-10 text-slate-100 md:block" />
            <section className="flex items-center justify-center p-8 sm:p-10">
              <p className="text-sm text-slate-600">Loading...</p>
            </section>
          </div>
        </main>
      }
    >
      <ChangePasswordPage />
    </Suspense>
  );
}

ChangePasswordPageWrapper.displayName = "ChangePasswordPageWrapper";

export default ChangePasswordPageWrapper;
