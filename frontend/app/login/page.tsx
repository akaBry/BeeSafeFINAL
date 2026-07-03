"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff } from "lucide-react";

const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:4000";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [forgotLoading, setForgotLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("verified") === "1") {
      setMessage("Email verified. You can sign in now.");
    }
    if (params.get("checkEmail") === "1") {
      setMessage("Check your email and click the verification link to sign in.");
    }
  }, []);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setLoading(true);

    try {
      const res = await fetch(`${API_BASE}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ email, password }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Login failed");
      }

      const loginData = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        requires_password_change?: boolean;
      };
      if (loginData.requires_password_change) {
        router.push("/change-password");
        return;
      }

      const meRes = await fetch(`${API_BASE}/api/me`, {
        credentials: "include",
      });

      if (!meRes.ok) {
        const data = await meRes.json().catch(() => ({}));
        throw new Error(data.error || "Login failed");
      }

      router.push("/dashboard");
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Login failed";
      setError(message);
    } finally {
      setLoading(false);
    }
  }

  async function onForgotPassword() {
    if (!email) {
      setError("Please enter your account email first.");
      return;
    }

    setError(null);
    setMessage(null);
    setForgotLoading(true);

    try {
      const res = await fetch(`${API_BASE}/api/auth/forgot-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Could not send reset email");
      }

      setMessage(
        "If an account exists for that email, we've sent password reset instructions.",
      );
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : "Could not send password reset email";
      setError(msg);
    } finally {
      setForgotLoading(false);
    }
  }

  return (
    <main className="flex min-h-dvh items-center justify-center bg-slate-100 px-4 py-8 sm:px-6 sm:py-12">
      <div className="mx-auto grid w-full max-w-5xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl sm:max-w-xl md:max-w-5xl md:grid-cols-2">
        <section className="hidden bg-blue-700 p-8 text-slate-100 sm:p-10 md:block">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-blue-300 sm:text-sm">
            BeeSafe Portal
          </p>
          <h1 className="mt-4 text-2xl font-semibold leading-tight sm:text-3xl">
            Secure access for treatment center operations
          </h1>
          <p className="mt-4 text-base leading-relaxed text-slate-300">
            Sign in to manage residents, appointments, and compliance checks in
            one dashboard.
          </p>
        </section>

        <section className="p-6 sm:p-8 md:p-10">
          <h2 className="text-2xl font-semibold text-slate-900 sm:text-3xl">
            Sign in
          </h2>
          <p className="mt-2 text-base text-slate-600">
            Use your BeeSafe account to continue.
          </p>

          <form onSubmit={onSubmit} className="mt-8 space-y-5">
            <div>
              <label className="block text-base font-medium text-slate-700">
                Email
              </label>
              <input
                className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-3 text-base text-slate-900 outline-none transition focus:border-blue-600 focus:ring-2 focus:ring-blue-200"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>

            <div>
              <label className="block text-base font-medium text-slate-700">
                Password
              </label>
              <div className="relative mt-2">
                <input
                  className="w-full rounded-lg border border-slate-300 px-3 py-3 pr-11 text-base text-slate-900 outline-none transition focus:border-blue-600 focus:ring-2 focus:ring-blue-200"
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  autoComplete="current-password"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute inset-y-0 right-0 flex items-center px-3 text-gray-600 hover:text-slate-900 cursor-pointer"
                  aria-label={showPassword ? "Show password" : "Hide password"}
                >
                  {showPassword ? <Eye size={20} /> : <EyeOff size={20} />}
                </button>
              </div>
            </div>

            {error && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-3 text-base text-rose-700">
                {error}
              </div>
            )}

            {message && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-3 text-base text-emerald-700">
                {message}
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="button"
                onClick={onForgotPassword}
                disabled={forgotLoading}
                className="text-base font-semibold text-blue-700 hover:text-blue-800 disabled:opacity-60"
              >
                {forgotLoading ? "Sending reset link..." : "Forgot password?"}
              </button>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-lg bg-blue-700 px-4 py-3 text-base font-semibold text-white transition hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-70"
            >
              {loading ? "Signing in..." : "Sign In"}
            </button>
          </form>

          <div className="mt-6 space-y-3 text-base text-slate-600">
            <p>
              New facility?{" "}
              <Link
                href="/register"
                className="font-semibold text-blue-700 hover:text-blue-800"
              >
                Create admin account
              </Link>
            </p>

            <p className="pt-1 text-sm text-slate-500 sm:text-base">
              <Link
                href="/"
                className="inline-flex items-center gap-1 font-medium text-slate-500 hover:text-slate-700"
              >
                <span aria-hidden="true">←</span>
                <span>Back to home</span>
              </Link>
            </p>
          </div>
        </section>
      </div>
    </main>
  );
}
