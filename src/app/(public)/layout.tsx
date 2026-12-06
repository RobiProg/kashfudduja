import Link from "next/link";
import type { ReactNode } from "react";

export default function PublicLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <div className="flex min-h-screen flex-col">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-md focus:bg-[var(--kwoms-primary)] focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-white"
      >
        Skip to main content
      </a>

      <header className="border-b border-[var(--kwoms-border)] bg-[var(--kwoms-surface)]">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <Link href="/" className="flex items-center gap-3 text-left">
            <span
              aria-hidden="true"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--kwoms-primary)] text-sm font-semibold text-white"
            >
              K
            </span>
            <span>
              <span className="block text-sm font-semibold tracking-tight text-[var(--kwoms-text)]">
                KWOMS
              </span>
              <span className="block text-xs text-[var(--kwoms-text-muted)]">
                Kashfudduja Welfare Organization
              </span>
            </span>
          </Link>

          <nav
            aria-label="Primary navigation"
            className="flex flex-wrap items-center gap-3 text-sm"
          >
            <Link
              href="/member"
              className="rounded-md px-3 py-1.5 font-medium text-[var(--kwoms-text-muted)] transition-colors hover:bg-[var(--kwoms-bg)] hover:text-[var(--kwoms-text)]"
            >
              Member Portal (Placeholder)
            </Link>
            <Link
              href="/admin"
              className="rounded-md border border-[var(--kwoms-border)] bg-[var(--kwoms-surface)] px-3 py-1.5 font-medium text-[var(--kwoms-text)] transition-colors hover:bg-[var(--kwoms-bg)]"
            >
              Admin Console (Placeholder)
            </Link>
          </nav>
        </div>
      </header>

      <main id="main-content" className="mx-auto w-full max-w-6xl flex-1 px-4 py-10 sm:px-6">
        {children}
      </main>

      <footer className="border-t border-[var(--kwoms-border)] bg-[var(--kwoms-surface)]">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-6 text-xs text-[var(--kwoms-text-muted)] sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p>Kashfudduja Welfare Organization Management System (KWOMS) — Milestone 0 Foundation</p>
          <p>
            Provisional visual system; official branding and public copy pending owner approval.
          </p>
        </div>
      </footer>
    </div>
  );
}
