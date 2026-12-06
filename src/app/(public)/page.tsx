import Link from "next/link";

const PLANNED_AREAS = [
  {
    title: "Membership & Contributions",
    summary:
      "Public membership applications, administrator approval, monthly obligations, partial/advance allocations, and member receipts.",
    status: "Planned (Milestone 4)",
  },
  {
    title: "Donations & Payment Verification",
    summary:
      "Permanent fund and active campaign donations with Zakat restrictions, server-side provider verification, and offline proof review.",
    status: "Planned (Milestone 5)",
  },
  {
    title: "Unified Fund Ledger & Transparency",
    summary:
      "Auditable fund-movement ledger, opening balances, transfers, approval thresholds, and privacy-filtered member transparency.",
    status: "Planned (Milestones 3 & 7)",
  },
  {
    title: "Beneficiary Privacy & Governance",
    summary:
      "Administrator-only beneficiary records, private object storage, external committee approval evidence, and immutable audit history.",
    status: "Planned (Milestones 2 & 6)",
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
          Milestone 0 • Application Foundation Shell
        </div>

        <h1
          id="foundation-heading"
          className="mt-4 text-2xl font-semibold tracking-tight text-[var(--kwoms-text)] sm:text-3xl"
        >
          Kashfudduja Welfare Organization Management System
        </h1>

        <p className="mt-3 max-w-3xl text-sm leading-6 text-[var(--kwoms-text-muted)] sm:text-base">
          This Next.js App Router modular monolith provides the technical foundation for KWOMS on
          Vercel and Neon PostgreSQL. Business workflows, OTP authentication, financial ledger
          tables, payments, and live organization metrics are intentionally not enabled yet and
          await data model review and owner policy sign-off.
        </p>

        <div className="mt-6 flex flex-wrap gap-3">
          <Link
            href="/api/v1/health"
            className="inline-flex items-center rounded-lg bg-[var(--kwoms-primary)] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[var(--kwoms-primary-hover)]"
          >
            Inspect API Health Endpoint
          </Link>
          <Link
            href="/member"
            className="inline-flex items-center rounded-lg border border-[var(--kwoms-border)] bg-[var(--kwoms-surface)] px-4 py-2 text-sm font-medium text-[var(--kwoms-text)] transition-colors hover:bg-[var(--kwoms-bg)]"
          >
            Member Placeholder
          </Link>
          <Link
            href="/admin"
            className="inline-flex items-center rounded-lg border border-[var(--kwoms-border)] bg-[var(--kwoms-surface)] px-4 py-2 text-sm font-medium text-[var(--kwoms-text)] transition-colors hover:bg-[var(--kwoms-bg)]"
          >
            Admin Placeholder
          </Link>
        </div>
      </section>

      <section aria-labelledby="roadmap-heading" className="space-y-4">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
          <h2 id="roadmap-heading" className="text-lg font-semibold text-[var(--kwoms-text)]">
            Planned System Capabilities
          </h2>
          <p className="text-xs text-[var(--kwoms-text-muted)]">
            Structural roadmap only — no fabricated statistics, balances, or testimonials.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          {PLANNED_AREAS.map((area) => (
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
