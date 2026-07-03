"use client";

import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";

const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:4000";

function RegisterCaregiverContent() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token")?.trim() ?? "";
  const [status, setStatus] = useState<"idle" | "verifying" | "success" | "error">(
    token ? "verifying" : "idle",
  );
  const [message, setMessage] = useState<string>("");

  useEffect(() => {
    async function verifyInvite() {
      if (!token) return;

      try {
        setStatus("verifying");
        const res = await fetch(`${API_BASE}/api/auth/verify-caregiver-invite`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token }),
        });

        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setStatus("error");
          setMessage(data?.error ?? "Could not verify this invite.");
          return;
        }

        setStatus("success");
        setMessage(
          "Account verified. Use the temporary password from your email to sign in.",
        );
      } catch {
        setStatus("error");
        setMessage("Could not connect to the server.");
      }
    }

    verifyInvite();
  }, [token]);

  return (
    <main className="min-h-screen bg-slate-100 px-6 py-12">
      <div className="mx-auto grid w-full max-w-5xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl md:grid-cols-2">
        <section className="hidden bg-blue-700 p-10 text-slate-100 md:block">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-blue-300">
            BeeSafe Team Access
          </p>
          <h1 className="mt-4 text-3xl font-semibold leading-tight">
            Verify your caregiver invitation
          </h1>
          <p className="mt-4 text-sm text-slate-300">
            Invitations are sent by your facility administrator via email.
          </p>
        </section>

        <section className="p-8 sm:p-10">
          <h2 className="text-2xl font-semibold text-slate-900">
            Caregiver Verification
          </h2>

          {!token && (
            <div className="mt-6 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
              No verification token found. Open this page from your invitation email.
            </div>
          )}

          {status === "verifying" && (
            <div className="mt-6 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">
              Verifying your account...
            </div>
          )}

          {status === "success" && (
            <div className="mt-6 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
              {message}
            </div>
          )}

          {status === "error" && (
            <div className="mt-6 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
              {message}
            </div>
          )}

          <p className="mt-6 text-sm text-slate-600">
            Ready to continue?{" "}
            <Link
              href="/login"
              className="font-semibold text-blue-700 hover:text-blue-800"
            >
              Go to sign in
            </Link>
          </p>
        </section>
      </div>
    </main>
  );
}

export default function RegisterCaregiverPage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-slate-100 px-6 py-12">
          <div className="mx-auto w-full max-w-5xl rounded-2xl border border-slate-200 bg-white p-8 text-sm text-slate-700 shadow-xl sm:p-10">
            Loading invitation details...
          </div>
        </main>
      }
    >
      <RegisterCaregiverContent />
    </Suspense>
  );
}
