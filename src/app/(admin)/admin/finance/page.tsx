import { redirect } from "next/navigation";
import { AdminFinanceConsole } from "@/components/AdminFinanceConsole";
import { StatusBadge } from "@/components/StatusBadge";
import { getServerPageSession } from "@/modules/auth/server-session";

export const dynamic = "force-dynamic";

export default async function AdminFinancePage() {
  const session = await getServerPageSession();
  if (!session) {
    redirect("/login");
  }
  if (session.user.role !== "ADMIN") {
    redirect("/member");
  }

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-[var(--kwoms-border)] bg-[var(--kwoms-surface)] p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold text-[var(--kwoms-text)]">
              Funds, Campaigns, Ledger &amp; Expenses
            </h1>
            <p className="mt-1 text-sm text-[var(--kwoms-text-muted)]">
              Milestone 3 financial core — BDT 5,000 approval threshold, 7-day fund-level
              anti-splitting (`POL-06`), Zakat transfer isolation (`BR-44`), and immutable ledger
              postings.
            </p>
          </div>
          <StatusBadge label="Milestone 3 Finance" tone="success" />
        </div>
      </section>

      <AdminFinanceConsole csrfToken={session.csrfToken} />
    </div>
  );
}
