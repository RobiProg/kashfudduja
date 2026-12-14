import { redirect } from "next/navigation";
import { MemberPortalConsole } from "@/components/MemberPortalConsole";
import { StatusBadge } from "@/components/StatusBadge";
import { getServerPageSession } from "@/modules/auth/server-session";

export const dynamic = "force-dynamic";

export default async function MemberPage() {
  const session = await getServerPageSession();
  if (!session) {
    redirect("/login");
  }

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-[var(--kwoms-border)] bg-[var(--kwoms-surface)] p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold text-[var(--kwoms-text)]">
              Welcome, {session.user.fullName}
            </h1>
            <p className="mt-1 text-sm text-[var(--kwoms-text-muted)]">
              Authenticated via HTTP-only session cookie (expires{" "}
              {session.session.idleExpiresAt.toLocaleString()}).
            </p>
          </div>
          <StatusBadge label={`Authenticated (${session.user.role})`} tone="success" />
        </div>
      </section>

      <MemberPortalConsole csrfToken={session.csrfToken} />

      <section className="rounded-xl border border-[var(--kwoms-border)] bg-[var(--kwoms-surface)] p-6">
        <h2 className="text-base font-semibold text-[var(--kwoms-text)]">
          Member Capabilities Roadmap
        </h2>
        <p className="mt-2 text-sm text-[var(--kwoms-text-muted)]">
          Contribution obligations, payment allocations, advance credits, and personal donation
          receipts are scheduled for Milestones 4–5. No placeholder or fabricated financial balances
          are displayed.
        </p>
      </section>
    </div>
  );
}
