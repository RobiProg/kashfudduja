import Link from "next/link";

export default function AdminPlaceholderPage() {
  return (
    <main className="mx-auto max-w-3xl px-4 py-12 sm:px-6">
      <div className="rounded-xl border border-[var(--kwoms-warning-border)] bg-[var(--kwoms-warning-bg)] p-6 text-[var(--kwoms-warning-text)]">
        <p className="text-xs font-semibold tracking-wide uppercase">
          Milestone 0 Placeholder — Authentication Not Enabled
        </p>
        <h1 className="mt-2 text-2xl font-semibold">Administrator Console (Not Yet Active)</h1>
        <p className="mt-3 text-sm leading-6">
          This route is a structural placeholder only. Single-active-administrator enforcement,
          HTTP-only cookie sessions, fresh-OTP sensitive-action gates, and audit logging are
          scheduled for Milestone 2 and are not implemented in Milestone 0. Do not treat this route
          as secured or production-ready.
        </p>
        <div className="mt-5">
          <Link
            href="/"
            className="inline-flex items-center rounded-lg border border-current px-3.5 py-1.5 text-sm font-medium hover:opacity-85"
          >
            Back to Public Landing Shell
          </Link>
        </div>
      </div>
    </main>
  );
}
