import Link from "next/link";

export default function LandingPage() {
  return (
    <main className="min-h-screen bg-gradient-to-b from-blue-50 via-white to-blue-100 text-slate-800">
      <div className="mx-auto flex h-full min-h-screen max-w-4xl flex-col px-6 py-10">
        <header className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-500/10 ring-1 ring-blue-400/40">
              <span className="text-sm font-semibold text-blue-300">B</span>
            </div>
            <span className="text-lg font-semibold tracking-tight">
              BeeSafe
            </span>
          </div>

          <nav className="flex items-center gap-4 text-sm">
            <a
              href="#about"
              className="hidden rounded-full px-3 py-1.5 font-medium text-slate-600 hover:text-blue-900 hover:bg-blue-100 transition md:inline-flex md:items-center md:justify-center"
            >
              About us
            </a>
            <a
              href="#contact"
              className="hidden rounded-full px-3 py-1.5 font-medium text-slate-600 hover:text-blue-900 hover:bg-blue-100 transition md:inline-flex md:items-center md:justify-center"
            >
              Contact
            </a>
            <Link
              href="/login"
              className="rounded-full px-3 py-1.5 font-medium text-slate-700 hover:text-blue-900 hover:bg-blue-100 transition"
            >
              Sign in
            </Link>
            <Link
              href="/register"
              className="hidden rounded-full border border-blue-300 bg-blue-100 px-4 py-1.5 text-sm font-semibold text-blue-800 shadow-sm hover:bg-blue-200 md:inline-flex md:items-center md:justify-center"
            >
              Register as admin
            </Link>
          </nav>
        </header>

        <section className="mt-16">
          <p className="inline-flex items-center rounded-full border border-blue-200 bg-blue-100 px-3 py-1 text-xs font-medium uppercase tracking-[0.22em] text-blue-700">
            Purpose-built for treatment centers
          </p>

          <h1 className="mt-6 text-balance text-4xl font-semibold tracking-tight sm:text-5xl">
            Keep every patient
            <span className="block bg-gradient-to-r from-blue-700 via-blue-500 to-sky-500 bg-clip-text text-transparent">
              safe, scheduled, and supported.
            </span>
          </h1>

          <p className="mt-4 max-w-2xl text-sm text-slate-600 sm:text-base">
            BeeSafe brings scheduling, coordination, and compliance workflows
            into one secure dashboard so your team can focus on care—not
            spreadsheets.
          </p>
        </section>

        <section className="mt-14 space-y-6">
          <h2 className="text-xl font-semibold text-slate-900">
            What BeeSafe does
          </h2>
          <ul className="space-y-3 text-sm text-slate-600">
            <li className="flex items-start gap-3">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-blue-400" />
              <span>
                <strong className="text-slate-900">Patient management</strong> —
                Track residents and their care plans in one place.
              </span>
            </li>
            <li className="flex items-start gap-3">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-blue-400" />
              <span>
                <strong className="text-slate-900">
                  Appointments & scheduling
                </strong>{" "}
                — Manage medications, dialysis, and other treatments with clear
                timelines.
              </span>
            </li>
            <li className="flex items-start gap-3">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-blue-400" />
              <span>
                <strong className="text-slate-900">
                  Caregiver coordination
                </strong>{" "}
                — Admins invite nurses and caregivers; staff see only what they
                need for their shift.
              </span>
            </li>
            <li className="flex items-start gap-3">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-blue-400" />
              <span>
                <strong className="text-slate-900">
                  Compliance & security
                </strong>{" "}
                — HIPAA-aware practices and secure access so facilities stay
                audit-ready.
              </span>
            </li>
          </ul>
        </section>

        <section className="mt-14 rounded-2xl border border-blue-200 bg-white p-6 shadow-sm sm:p-8">
          <h2 className="text-lg font-semibold text-slate-900">Get started</h2>
          <p className="mt-1 text-sm text-slate-600">
            Choose the option that matches your role.
          </p>

          <div className="mt-6 space-y-4">
            <div className="flex flex-col gap-2 rounded-xl border border-blue-200 bg-blue-50 p-4">
              <p className="text-sm font-medium text-slate-900">
                I’m a facility or program administrator
              </p>
              <p className="text-xs text-slate-600">
                Create your facility account, then invite nurses and caregivers
                to your team.
              </p>
              <Link
                href="/register"
                className="mt-1 inline-flex w-fit items-center justify-center rounded-full bg-blue-600 px-5 py-2 text-sm font-semibold text-white transition hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-300"
              >
                Register as facility admin
              </Link>
            </div>

            <div className="flex flex-col gap-2 rounded-xl border border-blue-200 bg-white p-4">
              <p className="text-sm font-medium text-slate-900">
                I already have an account
              </p>
              <p className="text-xs text-slate-600">
                Sign in to access the BeeSafe dashboard, patients, and
                appointments.
              </p>
              <Link
                href="/login"
                className="mt-1 inline-flex w-fit items-center justify-center rounded-full border border-blue-300 bg-blue-50 px-5 py-2 text-sm font-semibold text-blue-800 transition hover:bg-blue-100"
              >
                Sign in to BeeSafe
              </Link>
            </div>
          </div>
        </section>

        <section
          id="about"
          className="mt-14 rounded-2xl border border-slate-200 bg-white/70 p-6 text-sm text-slate-700 shadow-sm sm:p-8"
        >
          <h2 className="text-lg font-semibold text-slate-900">
            About BeeSafe
          </h2>
          <p className="mt-2">
            BeeSafe was created with residential treatment centers in mind. We
            bring scheduling, transportation, and care coordination together so
            teams can focus on what matters most: consistent, safe care for
            every patient.
          </p>
          <p className="mt-2">
            Our goal is to remove the friction of scattered spreadsheets,
            message threads, and whiteboards by giving administrators and
            caregivers a single, secure place to stay aligned on who needs to be
            where, and when.
          </p>
        </section>

        <section
          id="contact"
          className="mt-8 rounded-2xl border border-slate-200 bg-blue-700 px-6 py-6 text-sm text-slate-100 shadow-sm sm:px-8 sm:py-7"
        >
          <h2 className="text-lg font-semibold text-white">Contact us</h2>
          <p className="mt-2 text-slate-200">
            Have questions about BeeSafe or want to see if it&apos;s a fit for
            your facility?
          </p>
          <div className="mt-4 space-y-1">
            <p>
              <span className="font-medium text-slate-100">Email: </span>
              <a
                href="mailto:beesafeadmin@gmail.com"
                className="text-blue-200 underline underline-offset-2 hover:text-blue-100"
              >
                beesafeadmin@gmail.com
              </a>
            </p>
          </div>
        </section>

        <div className="mt-12 flex flex-wrap gap-6 text-xs text-slate-600 sm:text-sm">
          <span className="flex items-center gap-2">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
            HIPAA-aware practices
          </span>
          <span className="flex items-center gap-2">
            <span className="h-1.5 w-1.5 rounded-full bg-blue-400" />
            Built for residential treatment
          </span>
          <span className="flex items-center gap-2">
            <span className="h-1.5 w-1.5 rounded-full bg-amber-300" />
            Staff-ready in under a week
          </span>
        </div>
      </div>
    </main>
  );
}
