import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { AppShell } from "@/components/AppShell";
import { LogoutButton } from "@/components/LogoutButton";
import { getServerPageSession } from "@/modules/auth/server-session";

export const dynamic = "force-dynamic";

export default async function MemberLayout({ children }: Readonly<{ children: ReactNode }>) {
  const session = await getServerPageSession();
  if (!session) {
    redirect("/login");
  }

  return (
    <AppShell
      areaLabel={`Member Portal • ${session.user.fullName}`}
      navItems={[
        { href: "/member", label: "Overview" },
        ...(session.user.role === "ADMIN" ? [{ href: "/admin", label: "Admin Console" }] : []),
      ]}
      rightSlot={<LogoutButton csrfToken={session.csrfToken} />}
    >
      {children}
    </AppShell>
  );
}
