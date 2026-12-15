import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { AppShell } from "@/components/AppShell";
import { LogoutButton } from "@/components/LogoutButton";
import { getServerPageSession } from "@/modules/auth/server-session";

export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: Readonly<{ children: ReactNode }>) {
  const session = await getServerPageSession();
  if (!session) {
    redirect("/login");
  }
  if (session.user.role !== "ADMIN") {
    redirect("/member");
  }

  return (
    <AppShell
      areaLabel={`Administrator Console • ${session.user.fullName}`}
      navItems={[
        { href: "/admin", label: "Security & Audit" },
        { href: "/admin/membership", label: "Membership" },
        { href: "/admin/finance", label: "Funds & Ledger" },
        { href: "/member", label: "Member View" },
      ]}
      rightSlot={<LogoutButton csrfToken={session.csrfToken} />}
    >
      {children}
    </AppShell>
  );
}
