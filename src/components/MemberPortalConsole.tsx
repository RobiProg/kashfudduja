"use client";

import { useEffect, useState } from "react";
import { StatusBadge } from "@/components/StatusBadge";

interface PendingHandoverItem {
  handoverId: string;
  reason: string;
  fromAdminUser: { id: string; fullName: string };
  createdAt: string;
  nomineeAccepted: boolean;
  nomineeAcceptedAt: string | null;
}

interface MemberPortalConsoleProps {
  csrfToken: string;
}

export function MemberPortalConsole({ csrfToken }: MemberPortalConsoleProps) {
  const [pendingHandovers, setPendingHandovers] = useState<PendingHandoverItem[]>([]);
  const [selectedHandoverId, setSelectedHandoverId] = useState<string | null>(null);
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function loadPending() {
    const res = await fetch("/api/v1/admin/handover/pending", { credentials: "same-origin" });
    if (res.ok) {
      const data = (await res.json()) as { items?: PendingHandoverItem[] };
      setPendingHandovers(data.items ?? []);
    }
  }

  useEffect(() => {
    let active = true;
    async function init() {
      const res = await fetch("/api/v1/admin/handover/pending", { credentials: "same-origin" });
      if (active && res.ok) {
        const data = (await res.json()) as { items?: PendingHandoverItem[] };
        if (active) setPendingHandovers(data.items ?? []);
      }
    }
    void init();
    return () => {
      active = false;
    };
  }, []);

  async function requestNomineeOtp(handoverId: string) {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch("/api/v1/auth/otp/request", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "content-type": "application/json",
          "x-kwoms-csrf": csrfToken,
        },
        body: JSON.stringify({
          purpose: "ADMIN_HANDOVER",
          actionResourceId: handoverId,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        challengeId?: string;
        error?: { message?: string };
      };
      if (!res.ok || !body.challengeId) {
        throw new Error(body.error?.message || "Unable to send handover OTP");
      }
      setSelectedHandoverId(handoverId);
      setChallengeId(body.challengeId);
      setMessage("Handover acceptance OTP dispatched to your phone.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to request OTP");
    } finally {
      setBusy(false);
    }
  }

  async function verifyNomineeOtp() {
    if (!challengeId) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch("/api/v1/auth/otp/verify", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "content-type": "application/json",
          "x-kwoms-csrf": csrfToken,
        },
        body: JSON.stringify({
          purpose: "ADMIN_HANDOVER",
          challengeId,
          code: otpCode,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
      if (!res.ok) {
        throw new Error(body.error?.message || "Failed to verify handover OTP");
      }
      setOtpCode("");
      setChallengeId(null);
      setSelectedHandoverId(null);
      setMessage(
        "Handover acceptance verified. The outgoing administrator may now finalize handover.",
      );
      await loadPending();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Verification failed");
    } finally {
      setBusy(false);
    }
  }

  if (pendingHandovers.length === 0) {
    return null;
  }

  return (
    <section className="rounded-xl border border-[var(--kwoms-border)] bg-[var(--kwoms-surface)] p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-semibold text-[var(--kwoms-text)]">
          Pending Administrator Handover Nomination
        </h2>
        <StatusBadge label="Action Required" tone="warning" />
      </div>

      {error ? (
        <p className="mt-3 text-sm text-red-800" role="alert">
          {error}
        </p>
      ) : null}
      {message ? <p className="mt-3 text-sm text-emerald-900">{message}</p> : null}

      <div className="mt-4 space-y-4">
        {pendingHandovers.map((item) => (
          <div
            key={item.handoverId}
            className="rounded-lg border border-[var(--kwoms-border)] bg-[var(--kwoms-bg)] p-4 text-sm"
          >
            <p className="font-medium text-[var(--kwoms-text)]">
              From: {item.fromAdminUser.fullName}
            </p>
            <p className="mt-1 text-[var(--kwoms-text-muted)]">Reason: {item.reason}</p>
            <div className="mt-3 flex flex-wrap items-center gap-3">
              {item.nomineeAccepted ? (
                <StatusBadge label="Accepted (Fresh OTP Valid)" tone="success" />
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void requestNomineeOtp(item.handoverId)}
                  className="rounded-md bg-[var(--kwoms-primary)] px-3 py-1.5 text-xs font-medium text-white hover:bg-[var(--kwoms-primary-hover)] disabled:opacity-50"
                >
                  Request Acceptance OTP
                </button>
              )}
            </div>

            {selectedHandoverId === item.handoverId && challengeId ? (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="6-digit OTP"
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value)}
                  className="rounded-md border border-[var(--kwoms-border)] bg-white px-2.5 py-1 text-sm"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void verifyNomineeOtp()}
                  className="rounded-md bg-[var(--kwoms-primary)] px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50"
                >
                  Verify Acceptance
                </button>
              </div>
            ) : null}
          </div>
        ))}
      </div>
    </section>
  );
}
