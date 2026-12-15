import Link from "next/link";

const CAPABILITY_ROADMAP = [
  {
    title: "Authentication, Sessions & Audit",
    summary:
      "Phone OTP login, HTTP-only cookie sessions, CSRF & Origin protection, single active administrator enforcement, and immutable audit logs.",
    status: "Active (Milestone 2)",
  },
  {
    title: "Funds, Ledger & Expenses",
    summary:
      "Permanent funds, temporary campaigns, opening balances, non-Zakat transfers, BDT 5,000 threshold, and fund-level anti-splitting controls.",
    status: "Completed (Milestone 3)",
  },
  {
    title: "Membership & Monthly Contributions",
    summary:
      "Membership applications, approval-month obligations, partial/advance payments, and reserved-target advance credit.",
    status: "Active (Milestone 4)",
  },
  {
    title: "Donations, Beneficiaries & Reporting",
    summary:
      "Server-verified donations, refunds, receipts, private beneficiary assistance, reminders, and ledger-derived reports.",
    status: "Planned (Milestones 5–7)",
  },
];

export default function PublicLandingPage() {
  return (
    <div className="space-y-8">
      <section
        aria-labelledby="foundation-heading"
        className="rounded-xl border border-[var(--kwoms-border)] bg-[var(--kwoms-surface)] p-6 shadow-xs sm:p-8"
      >
        <div className="inline-flex items-center gap-2 rounded-full bg-[var(--kwoms-primary-soft)] px-3 py-1 text-xs font-medium text-[var(--kwoms-primary)]">
          Milestone 4 • Memberships &amp; Contributions
        </div>

        <h1
          id="foundation-heading"
          className="mt-4 text-2xl font-semibold tracking-tight text-[var(--kwoms-text)] sm:text-3xl"
        >
          Kashfudduja Welfare Organization Management System
        </h1>

        <p className="mt-3 max-w-3xl text-sm leading-6 text-[var(--kwoms-text-muted)] sm:text-base">
          KWOMS is built as a Next.js App Router modular monolith on Vercel and Neon PostgreSQL.
          Phone OTP authentication, HTTP-only cookie sessions, action-bound fresh-OTP authorization,
          immutable audit logging, financial ledger controls, membership applications, and monthly
          contribution allocation are active; online payments and donation workflows follow in later
          milestones.
        </p>

        <div className="mt-6 flex flex-wrap gap-3">
          <Link
            href="/login"
            className="inline-flex items-center rounded-lg bg-[var(--kwoms-primary)] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[var(--kwoms-primary-hover)]"
          >
            Sign in
          </Link>
          <Link
            href="/member"
            className="inline-flex items-center rounded-lg border border-[var(--kwoms-border)] bg-[var(--kwoms-surface)] px-4 py-2 text-sm font-medium text-[var(--kwoms-text)] transition-colors hover:bg-[var(--kwoms-bg)]"
          >
            Member Portal
          </Link>
          <Link
            href="/admin"
            className="inline-flex items-center rounded-lg border border-[var(--kwoms-border)] bg-[var(--kwoms-surface)] px-4 py-2 text-sm font-medium text-[var(--kwoms-text)] transition-colors hover:bg-[var(--kwoms-bg)]"
          >
            Admin Console
          </Link>
          <Link
            href="/membership/apply"
            className="inline-flex items-center rounded-lg border border-[var(--kwoms-border)] bg-[var(--kwoms-surface)] px-4 py-2 text-sm font-medium text-[var(--kwoms-text)] transition-colors hover:bg-[var(--kwoms-bg)]"
          >
            Apply for Membership
          </Link>
        </div>
      </section>

      <section aria-labelledby="roadmap-heading" className="space-y-4">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
          <h2 id="roadmap-heading" className="text-lg font-semibold text-[var(--kwoms-text)]">
            System Capabilities
          </h2>
          <p className="text-xs text-[var(--kwoms-text-muted)]">
            Structural overview only — no fabricated statistics, balances, or testimonials.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          {CAPABILITY_ROADMAP.map((area) => (
            <article
              key={area.title}
              className="rounded-xl border border-[var(--kwoms-border)] bg-[var(--kwoms-surface)] p-5"
            >
              <div className="flex items-start justify-between gap-3">
                <h3 className="text-base font-semibold text-[var(--kwoms-text)]">{area.title}</h3>
                <span className="shrink-0 rounded-md border border-[var(--kwoms-border)] bg-[var(--kwoms-bg)] px-2 py-0.5 text-xs font-medium text-[var(--kwoms-text-muted)]">
                  {area.status}
                </span>
              </div>
              <p className="mt-2 text-sm leading-6 text-[var(--kwoms-text-muted)]">
                {area.summary}
              </p>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}
