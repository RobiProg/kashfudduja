"use client";

import { useEffect, useState } from "react";
import { StatusBadge } from "@/components/StatusBadge";

interface AuditLogItem {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  actorRoleSnapshot: string | null;
  occurredAt: string;
}

interface AdminSecurityConsoleProps {
  csrfToken: string;
}

export function AdminSecurityConsole({ csrfToken }: AdminSecurityConsoleProps) {
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [runtimeSmsMode, setRuntimeSmsMode] = useState<string>("unknown");
  const [smsModeInput, setSmsModeInput] = useState<"sandbox" | "disabled">("disabled");
  const [changeReason, setChangeReason] = useState("");
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState("");
  const [verifiedChallengeId, setVerifiedChallengeId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function loadSecurityState() {
    setErrorMessage(null);
    const [auditRes, settingsRes] = await Promise.all([
      fetch("/api/v1/audit-logs?limit=10", { credentials: "same-origin" }),
      fetch("/api/v1/settings", { credentials: "same-origin" }),
    ]);

    if (auditRes.ok) {
      const data = (await auditRes.json()) as { items?: AuditLogItem[] };
      setAuditLogs(data.items ?? []);
    }
    if (settingsRes.ok) {
      const sData = (await settingsRes.json()) as { runtimeSmsMode?: string };
      const mode = sData.runtimeSmsMode ?? "disabled";
      setRuntimeSmsMode(mode);
      if (mode === "sandbox" || mode === "disabled") {
        setSmsModeInput(mode);
      }
    }
  }

  useEffect(() => {
    let active = true;
    async function init() {
      const [auditRes, settingsRes] = await Promise.all([
        fetch("/api/v1/audit-logs?limit=10", { credentials: "same-origin" }),
        fetch("/api/v1/settings", { credentials: "same-origin" }),
      ]);
      if (!active) return;

      if (auditRes.ok) {
        const data = (await auditRes.json()) as { items?: AuditLogItem[] };
        if (active) setAuditLogs(data.items ?? []);
      }
      if (settingsRes.ok) {
        const sData = (await settingsRes.json()) as { runtimeSmsMode?: string };
        const mode = sData.runtimeSmsMode ?? "disabled";
        if (active) {
          setRuntimeSmsMode(mode);
          if (mode === "sandbox" || mode === "disabled") {
            setSmsModeInput(mode);
          }
        }
      }
    }
    void init();
    return () => {
      active = false;
    };
  }, []);

  async function requestSettingsOtp() {
    setBusy(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const res = await fetch("/api/v1/auth/otp/request", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "content-type": "application/json",
          "x-kwoms-csrf": csrfToken,
        },
        body: JSON.stringify({
          purpose: "SENSITIVE_ACTION",
          sensitiveAction: "SETTINGS_SMS_UPDATE",
        }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        challengeId?: string;
        error?: { message?: string };
      };
      if (!res.ok || !body.challengeId) {
        throw new Error(body.error?.message || "Failed to request fresh OTP");
      }
      setChallengeId(body.challengeId);
      setVerifiedChallengeId(null);
      setStatusMessage("Fresh OTP sent for SMS settings update.");
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Failed to request OTP");
    } finally {
      setBusy(false);
    }
  }

  async function verifySettingsOtp() {
    if (!challengeId) return;
    setBusy(true);
    setErrorMessage(null);
    try {
      const res = await fetch("/api/v1/auth/otp/verify", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "content-type": "application/json",
          "x-kwoms-csrf": csrfToken,
        },
        body: JSON.stringify({
          purpose: "SENSITIVE_ACTION",
          sensitiveAction: "SETTINGS_SMS_UPDATE",
          challengeId,
          code: otpCode,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        challengeId?: string;
        error?: { message?: string };
      };
      if (!res.ok || !body.challengeId) {
        throw new Error(body.error?.message || "OTP verification failed");
      }
      setVerifiedChallengeId(body.challengeId);
      setOtpCode("");
      setStatusMessage("Fresh OTP verified (single-use, valid 10 minutes).");
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "OTP verification failed");
    } finally {
      setBusy(false);
    }
  }

  async function saveSmsSettings() {
    if (!verifiedChallengeId) return;
    setBusy(true);
    setErrorMessage(null);
    try {
      const res = await fetch("/api/v1/settings", {
        method: "PATCH",
        credentials: "same-origin",
        headers: {
          "content-type": "application/json",
          "x-kwoms-csrf": csrfToken,
        },
        body: JSON.stringify({
          challengeId: verifiedChallengeId,
          providerMode: smsModeInput,
          senderIdConfigured: false,
          changeReason: changeReason || "Admin SMS settings review",
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
      if (!res.ok) {
        throw new Error(body.error?.message || "Failed to save SMS settings");
      }
      setVerifiedChallengeId(null);
      setChallengeId(null);
      setChangeReason("");
      setStatusMessage("SMS settings updated and audited.");
      await loadSecurityState();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Update failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      {errorMessage ? (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900"
        >
          {errorMessage}
        </div>
      ) : null}
      {statusMessage ? (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          {statusMessage}
        </div>
      ) : null}

      <section className="rounded-xl border border-[var(--kwoms-border)] bg-[var(--kwoms-surface)] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[var(--kwoms-text)]">
              SMS & Security Configuration (`SETTINGS_SMS_UPDATE`)
            </h2>
            <p className="mt-1 text-xs text-[var(--kwoms-text-muted)]">
              Runtime transport: <strong>{runtimeSmsMode}</strong> • Live SMS vendor & BTRC sender
              ID remain gated under POL-12.
            </p>
          </div>
          <StatusBadge label="Fresh OTP Required" tone="warning" />
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-medium text-[var(--kwoms-text)]">
              Provider Mode
            </label>
            <select
              value={smsModeInput}
              onChange={(e) => setSmsModeInput(e.target.value as "sandbox" | "disabled")}
              className="mt-1 w-full rounded-md border border-[var(--kwoms-border)] bg-white px-3 py-1.5 text-sm"
            >
              <option value="sandbox">sandbox (dev/test only)</option>
              <option value="disabled">disabled</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-[var(--kwoms-text)]">
              Change Reason
            </label>
            <input
              type="text"
              placeholder="Reason for configuration update"
              value={changeReason}
              onChange={(e) => setChangeReason(e.target.value)}
              className="mt-1 w-full rounded-md border border-[var(--kwoms-border)] bg-white px-3 py-1.5 text-sm"
            />
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          {!challengeId ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void requestSettingsOtp()}
              className="rounded-md border border-[var(--kwoms-border)] px-3 py-1.5 text-xs font-medium text-[var(--kwoms-text)] hover:bg-[var(--kwoms-bg)]"
            >
              1. Request Fresh OTP
            </button>
          ) : !verifiedChallengeId ? (
            <>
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
                onClick={() => void verifySettingsOtp()}
                className="rounded-md bg-[var(--kwoms-primary)] px-3 py-1.5 text-xs font-medium text-white"
              >
                2. Verify OTP
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => void saveSmsSettings()}
              className="rounded-md bg-[var(--kwoms-primary)] px-3 py-1.5 text-xs font-medium text-white"
            >
              3. Save Audited Setting
            </button>
          )}
        </div>
      </section>

      <section className="rounded-xl border border-[var(--kwoms-border)] bg-[var(--kwoms-surface)] p-5">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-[var(--kwoms-text)]">Recent Audit Events</h2>
          <button
            type="button"
            onClick={() => void loadSecurityState()}
            className="rounded-md border border-[var(--kwoms-border)] px-2.5 py-1 text-xs font-medium text-[var(--kwoms-text)] hover:bg-[var(--kwoms-bg)]"
          >
            Refresh
          </button>
        </div>

        {auditLogs.length === 0 ? (
          <p className="mt-3 text-sm text-[var(--kwoms-text-muted)]">
            No audit events recorded yet.
          </p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--kwoms-border)] text-[var(--kwoms-text-muted)]">
                  <th className="py-2 pr-3 font-medium">Action</th>
                  <th className="py-2 pr-3 font-medium">Entity</th>
                  <th className="py-2 pr-3 font-medium">Actor</th>
                  <th className="py-2 font-medium">Occurred</th>
                </tr>
              </thead>
              <tbody>
                {auditLogs.map((row) => (
                  <tr key={row.id} className="border-b border-[var(--kwoms-border)] last:border-0">
                    <td className="py-2 pr-3 font-medium text-[var(--kwoms-text)]">{row.action}</td>
                    <td className="py-2 pr-3 text-[var(--kwoms-text-muted)]">{row.entityType}</td>
                    <td className="py-2 pr-3 text-[var(--kwoms-text-muted)]">
                      {row.actorRoleSnapshot ?? "SYSTEM"}
                    </td>
                    <td className="py-2 text-[var(--kwoms-text-muted)]">
                      {new Date(row.occurredAt).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
