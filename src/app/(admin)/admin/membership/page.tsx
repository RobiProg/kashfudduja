import { redirect } from "next/navigation";
import { AdminMembershipConsole } from "@/components/AdminMembershipConsole";
import { StatusBadge } from "@/components/StatusBadge";
import { getServerPageSession } from "@/modules/auth/server-session";

export const dynamic = "force-dynamic";

export default async function AdminMembershipPage() {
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
            <h1 className="text-xl font-semibold">Membership &amp; Contributions</h1>
            <p className="mt-1 text-sm text-[var(--kwoms-text-muted)]">
              Milestone 4 — applications, members, monthly obligations, advance credits, and offline
              contribution verification.
            </p>
          </div>
          <StatusBadge label="Milestone 4" tone="success" />
        </div>
      </section>
      <AdminMembershipConsole csrfToken={session.csrfToken} />
    </div>
  );
}
