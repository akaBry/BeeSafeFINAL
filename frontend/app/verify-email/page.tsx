"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:4000";

export default function VerifyEmailPage() {
  const router = useRouter();
  const [status, setStatus] = useState<"loading" | "ok" | "error">("loading");
  const [message, setMessage] = useState("Verifying your email...");

  useEffect(() => {
    async function verify() {
      const token = new URLSearchParams(window.location.search).get("token") ?? "";
      if (!token.trim()) {
        setStatus("error");
        setMessage("Missing verification token.");
        return;
      }

      try {
        const res = await fetch(`${API_BASE}/api/auth/verify-admin-email`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token }),
        });

        const data = (await res.json().catch(() => ({}))) as { error?: string };
        if (!res.ok) {
          throw new Error(data.error ?? "Email verification failed");
        }

        setStatus("ok");
        setMessage("Email verified successfully. Redirecting to sign in...");
        // Small delay so users can see the success state before redirect.
        setTimeout(() => {
          router.push("/login?verified=1");
        }, 1500);
      } catch (err) {
        setStatus("error");
        setMessage(err instanceof Error ? err.message : "Email verification failed");
      }
    }

    verify();
  }, [router]);

  return (
    <main className="min-h-screen bg-slate-100 px-6 py-12">
      <div className="mx-auto max-w-xl rounded-2xl border border-slate-200 bg-white p-8 shadow-xl">
        <h1 className="text-2xl font-semibold text-slate-900">Verify Email</h1>
        <p className="mt-3 text-sm text-slate-700">{message}</p>

        {status !== "loading" && (
          <div className="mt-6">
            <Link
              href="/login"
              className="inline-flex rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800"
            >
              Go to sign in
            </Link>
          </div>
        )}
      </div>
    </main>
  );
}
