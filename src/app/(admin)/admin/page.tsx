import { redirect } from "next/navigation";
import { AdminSecurityConsole } from "@/components/AdminSecurityConsole";
import { StatusBadge } from "@/components/StatusBadge";
import { getServerPageSession } from "@/modules/auth/server-session";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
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
              Administrator Security &amp; Governance Console
            </h1>
            <p className="mt-1 text-sm text-[var(--kwoms-text-muted)]">
              Active single administrator: <strong>{session.user.fullName}</strong> • Session idle
              limit: 30 minutes (absolute 12 hours).
            </p>
          </div>
          <StatusBadge label="Single Active Admin" tone="success" />
        </div>

        <div className="mt-4 rounded-lg border border-[var(--kwoms-warning-border)] bg-[var(--kwoms-warning-bg)] px-4 py-3 text-xs text-[var(--kwoms-warning-text)]">
          <strong>Emergency Recovery Gated (POL-11):</strong> Emergency recovery remains disabled
          until two independent recovery custodian identities and confirmations are recorded.
        </div>
      </section>

      <AdminSecurityConsole csrfToken={session.csrfToken} />
    </div>
  );
}
