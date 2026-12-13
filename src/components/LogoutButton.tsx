"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

interface LogoutButtonProps {
  csrfToken: string;
}

export function LogoutButton({ csrfToken }: LogoutButtonProps) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function handleLogout() {
    setBusy(true);
    try {
      await fetch("/api/v1/auth/logout", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "x-kwoms-csrf": csrfToken,
        },
      });
    } finally {
      setBusy(false);
      router.push("/login");
      router.refresh();
    }
  }

  return (
    <button
      type="button"
      onClick={handleLogout}
      disabled={busy}
      className="rounded-md border border-[var(--kwoms-border)] bg-[var(--kwoms-surface)] px-3 py-1.5 text-sm font-medium text-[var(--kwoms-text)] transition-colors hover:bg-[var(--kwoms-bg)] disabled:opacity-50"
    >
      {busy ? "Signing out..." : "Sign out"}
    </button>
  );
}
