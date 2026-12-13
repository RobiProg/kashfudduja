import Link from "next/link";
import type { ReactNode } from "react";
import { AppShell } from "@/components/AppShell";

export default function PublicLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <AppShell
      areaLabel="Kashfudduja Welfare Organization"
      navItems={[
        { href: "/member", label: "Member Portal" },
        { href: "/admin", label: "Admin Console" },
      ]}
      rightSlot={
        <Link
          href="/login"
          className="rounded-md bg-[var(--kwoms-primary)] px-3 py-1.5 text-sm font-medium text-white transition-colors hover:bg-[var(--kwoms-primary-hover)]"
        >
          Sign in
        </Link>
      }
    >
      {children}
    </AppShell>
  );
}
