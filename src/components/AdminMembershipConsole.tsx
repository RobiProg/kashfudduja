"use client";

import { useEffect, useState } from "react";
import { StatusBadge } from "@/components/StatusBadge";

type ApplicationStatusFilter = "SUBMITTED" | "APPROVED" | "REJECTED" | "ALL";

interface ApplicationItem {
  id: string;
  applicantName: string;
  phone: string;
  email: string | null;
  address: string | null;
  occupation: string | null;
  notes: string | null;
  status: string;
  reviewNotes: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

interface MemberItem {
  id: string;
  membershipId: string;
  fullName: string;
  status: string;
  obligationStartYear: number;
  obligationStartMonth: number;
}

interface PaymentItem {
  id: string;
  amount: string;
  method: string;
  status: string;
  createdAt: string;
}

interface FundItem {
  id: string;
  name: string;
  isZakat: boolean;
  status: string;
}

interface AdminMembershipConsoleProps {
  csrfToken: string;
}

interface MembershipConsoleSnapshot {
  applications: ApplicationItem[];
  members: MemberItem[];
  payments: PaymentItem[];
  funds: FundItem[];
  configured: boolean;
  configFundId?: string;
  monthlyRate?: string;
  errors: string[];
}

async function readApiError(res: Response, fallback: string): Promise<string> {
  const body = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
  return body.error?.message || fallback;
}

async function fetchMembershipConsoleSnapshot(
  applicationFilter: ApplicationStatusFilter,
): Promise<MembershipConsoleSnapshot> {
  const appQuery =
    applicationFilter === "ALL"
      ? "/api/v1/membership-applications"
      : `/api/v1/membership-applications?status=${encodeURIComponent(applicationFilter)}`;

  const [appRes, memberRes, paymentRes, fundRes, configRes] = await Promise.all([
    fetch(appQuery, { credentials: "same-origin" }),
    fetch("/api/v1/members", { credentials: "same-origin" }),
    fetch("/api/v1/contributions/payments", { credentials: "same-origin" }),
    fetch("/api/v1/funds?includeInactive=1", { credentials: "same-origin" }),
    fetch("/api/v1/contributions/settings", { credentials: "same-origin" }),
  ]);

  const errors: string[] = [];
  let applications: ApplicationItem[] = [];
  let members: MemberItem[] = [];
  let payments: PaymentItem[] = [];
  let funds: FundItem[] = [];
  let configured = false;
  let configFundId: string | undefined;
  let monthlyRate: string | undefined;

  if (appRes.ok) {
    const body = (await appRes.json()) as { items?: ApplicationItem[] };
    applications = body.items ?? [];
  } else {
    errors.push(await readApiError(appRes, "Unable to load membership applications"));
  }

  if (memberRes.ok) {
    const body = (await memberRes.json()) as { items?: MemberItem[] };
    members = body.items ?? [];
  } else {
    errors.push(await readApiError(memberRes, "Unable to load members"));
  }

  if (paymentRes.ok) {
    const body = (await paymentRes.json()) as { items?: PaymentItem[] };
    payments = body.items ?? [];
  } else {
    errors.push(await readApiError(paymentRes, "Unable to load contribution payments"));
  }

  if (fundRes.ok) {
    const body = (await fundRes.json()) as { items?: FundItem[] };
    funds = body.items ?? [];
  } else {
    errors.push(await readApiError(fundRes, "Unable to load funds"));
  }

  if (configRes.ok) {
    const body = (await configRes.json()) as {
      configured?: boolean;
      value?: { designatedFundId?: string; monthlyRate?: string };
    };
    configured = Boolean(body.configured);
    if (body.value) {
      configFundId = body.value.designatedFundId ?? "";
      monthlyRate = body.value.monthlyRate ?? "";
    }
  } else {
    errors.push(await readApiError(configRes, "Unable to load contribution settings"));
  }

  return {
    applications,
    members,
    payments,
    funds,
    configured,
    configFundId,
    monthlyRate,
    errors,
  };
}

export function AdminMembershipConsole({ csrfToken }: AdminMembershipConsoleProps) {
  const [applications, setApplications] = useState<ApplicationItem[]>([]);
  const [applicationFilter, setApplicationFilter] = useState<ApplicationStatusFilter>("SUBMITTED");
  const [reviewNotesById, setReviewNotesById] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [members, setMembers] = useState<MemberItem[]>([]);
  const [payments, setPayments] = useState<PaymentItem[]>([]);
  const [funds, setFunds] = useState<FundItem[]>([]);
  const [configured, setConfigured] = useState(false);
  const [configFundId, setConfigFundId] = useState("");
  const [monthlyRate, setMonthlyRate] = useState("");
  const [changeReason, setChangeReason] = useState("");
  const [configChallengeId, setConfigChallengeId] = useState<string | null>(null);
  const [configOtp, setConfigOtp] = useState("");
  const [paymentChallengeId, setPaymentChallengeId] = useState<string | null>(null);
  const [paymentId, setPaymentId] = useState<string | null>(null);
  const [paymentOtp, setPaymentOtp] = useState("");
  const [targetYear, setTargetYear] = useState(() =>
    new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka", year: "numeric" }).format(
      new Date(),
    ),
  );
  const [targetMonth, setTargetMonth] = useState(() =>
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Dhaka",
      month: "2-digit",
    }).format(new Date()),
  );
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function applySnapshot(snapshot: MembershipConsoleSnapshot) {
    setApplications(snapshot.applications);
    setMembers(snapshot.members);
    setPayments(snapshot.payments);
    setFunds(snapshot.funds);
    setConfigured(snapshot.configured);
    if (snapshot.configFundId !== undefined) {
      setConfigFundId(snapshot.configFundId);
    }
    if (snapshot.monthlyRate !== undefined) {
      setMonthlyRate(snapshot.monthlyRate);
    }
    const firstError = snapshot.errors[0];
    if (firstError) {
      setError(firstError);
    }
  }

  async function refreshAll(filterOverride?: ApplicationStatusFilter) {
    setLoading(true);
    try {
      const snapshot = await fetchMembershipConsoleSnapshot(filterOverride ?? applicationFilter);
      applySnapshot(snapshot);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load membership console data");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    async function init() {
      try {
        const snapshot = await fetchMembershipConsoleSnapshot(applicationFilter);
        if (!active) return;
        applySnapshot(snapshot);
      } catch (err) {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Unable to load membership console data");
      } finally {
        if (active) setLoading(false);
      }
    }
    void init();
    return () => {
      active = false;
    };
  }, [applicationFilter]);

  async function updateMemberStatus(id: string, status: "ACTIVE" | "INACTIVE" | "LEFT") {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch(`/api/v1/members/${id}/status`, {
        method: "PATCH",
        credentials: "same-origin",
        headers: {
          "content-type": "application/json",
          "x-kwoms-csrf": csrfToken,
        },
        body: JSON.stringify({ status }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        error?: { message?: string };
      };
      if (!res.ok) {
        throw new Error(body.error?.message || "Unable to update member status");
      }
      setMessage(`Member status changed to ${status}.`);
      await refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to update member status");
    } finally {
      setBusy(false);
    }
  }

  async function reviewApplication(id: string, decision: "APPROVE" | "REJECT") {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch(`/api/v1/membership-applications/${id}/review`, {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "content-type": "application/json",
          "x-kwoms-csrf": csrfToken,
        },
        body: JSON.stringify({
          decision,
          reviewNotes: reviewNotesById[id]?.trim() || null,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        error?: { message?: string };
      };
      if (!res.ok) {
        throw new Error(body.error?.message || "Unable to review application");
      }
      setReviewNotesById((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      setMessage(`Application ${decision === "APPROVE" ? "approved" : "rejected"}.`);
      await refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to review application");
    } finally {
      setBusy(false);
    }
  }

  async function requestConfigOtp() {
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
          purpose: "SENSITIVE_ACTION",
          sensitiveAction: "CONTRIBUTION_CONFIG_UPDATE",
        }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        challengeId?: string;
        error?: { message?: string };
      };
      if (!res.ok || !body.challengeId) {
        throw new Error(body.error?.message || "Unable to request contribution config OTP");
      }
      setConfigChallengeId(body.challengeId);
      setMessage("Fresh OTP dispatched for contribution configuration.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to request OTP");
    } finally {
      setBusy(false);
    }
  }

  async function applyConfig() {
    if (!configChallengeId) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const verifyRes = await fetch("/api/v1/auth/otp/verify", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "content-type": "application/json",
          "x-kwoms-csrf": csrfToken,
        },
        body: JSON.stringify({
          purpose: "SENSITIVE_ACTION",
          sensitiveAction: "CONTRIBUTION_CONFIG_UPDATE",
          challengeId: configChallengeId,
          code: configOtp,
        }),
      });
      if (!verifyRes.ok) throw new Error("Unable to verify contribution config OTP");

      const patchRes = await fetch("/api/v1/contributions/settings", {
        method: "PATCH",
        credentials: "same-origin",
        headers: {
          "content-type": "application/json",
          "x-kwoms-csrf": csrfToken,
        },
        body: JSON.stringify({
          challengeId: configChallengeId,
          designatedFundId: configFundId,
          monthlyRate,
          changeReason,
        }),
      });
      const patchBody = (await patchRes.json().catch(() => ({}))) as {
        error?: { message?: string };
      };
      if (!patchRes.ok) {
        throw new Error(patchBody.error?.message || "Unable to update contribution config");
      }
      setConfigChallengeId(null);
      setConfigOtp("");
      setMessage("Contribution configuration updated.");
      await refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to apply configuration");
    } finally {
      setBusy(false);
    }
  }

  async function generateObligations() {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch("/api/v1/contributions/obligations", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "content-type": "application/json",
          "x-kwoms-csrf": csrfToken,
        },
        body: JSON.stringify({
          targetYear: Number(targetYear),
          targetMonth: Number(targetMonth),
        }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        error?: { message?: string };
      };
      if (!res.ok) {
        throw new Error(body.error?.message || "Unable to generate obligations");
      }
      setMessage("Monthly obligations generated.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to generate obligations");
    } finally {
      setBusy(false);
    }
  }

  async function requestPaymentOtp(id: string) {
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
          purpose: "SENSITIVE_ACTION",
          sensitiveAction: "RECEIPT_OR_OFFLINE_OVERRIDE",
          actionResourceId: id,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        challengeId?: string;
        error?: { message?: string };
      };
      if (!res.ok || !body.challengeId) {
        throw new Error(body.error?.message || "Unable to request payment OTP");
      }
      setPaymentId(id);
      setPaymentChallengeId(body.challengeId);
      setMessage("Fresh OTP dispatched for offline payment verification.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to request payment OTP");
    } finally {
      setBusy(false);
    }
  }

  async function verifyPayment(id: string, challengeId?: string) {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      if (challengeId) {
        const verifyRes = await fetch("/api/v1/auth/otp/verify", {
          method: "POST",
          credentials: "same-origin",
          headers: {
            "content-type": "application/json",
            "x-kwoms-csrf": csrfToken,
          },
          body: JSON.stringify({
            purpose: "SENSITIVE_ACTION",
            sensitiveAction: "RECEIPT_OR_OFFLINE_OVERRIDE",
            challengeId,
            code: paymentOtp,
          }),
        });
        if (!verifyRes.ok) throw new Error("Unable to verify payment OTP");
      }

      const res = await fetch(`/api/v1/contributions/payments/${id}/verify`, {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "content-type": "application/json",
          "x-kwoms-csrf": csrfToken,
        },
        body: JSON.stringify({ challengeId: challengeId ?? null }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        error?: { message?: string };
      };
      if (!res.ok) {
        throw new Error(body.error?.message || "Unable to verify payment");
      }
      setPaymentChallengeId(null);
      setPaymentId(null);
      setPaymentOtp("");
      setMessage("Contribution payment verified and receipt issued.");
      await refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to verify payment");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      {error ? (
        <div
          role="alert"
          className="sticky top-3 z-20 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900 shadow-xs"
        >
          {error}
        </div>
      ) : null}
      {message ? (
        <div
          role="status"
          className="sticky top-3 z-20 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900 shadow-xs"
        >
          {message}
        </div>
      ) : null}

      <section className="rounded-xl border bg-[var(--kwoms-surface)] p-6">
        <h2 className="text-lg font-semibold">Contribution Configuration</h2>
        <p className="mt-1 text-xs text-[var(--kwoms-text-muted)]">
          Current configuration: {configured ? "configured" : "not configured"}.
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <select
            value={configFundId}
            onChange={(e) => setConfigFundId(e.target.value)}
            className="rounded-lg border px-3 py-2"
          >
            <option value="">Select non-Zakat contribution fund</option>
            {funds
              .filter((fund) => !fund.isZakat && fund.status === "ACTIVE")
              .map((fund) => (
                <option key={fund.id} value={fund.id}>
                  {fund.name}
                </option>
              ))}
          </select>
          <input
            value={monthlyRate}
            onChange={(e) => setMonthlyRate(e.target.value)}
            placeholder="Monthly rate (BDT)"
            className="rounded-lg border px-3 py-2"
          />
          <input
            value={changeReason}
            onChange={(e) => setChangeReason(e.target.value)}
            placeholder="Change reason"
            className="rounded-lg border px-3 py-2 sm:col-span-2"
          />
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void requestConfigOtp()}
            className="rounded-lg border px-3 py-2 text-sm"
          >
            Request Fresh OTP
          </button>
          {configChallengeId ? (
            <>
              <input
                value={configOtp}
                onChange={(e) => setConfigOtp(e.target.value)}
                placeholder="6-digit OTP"
                maxLength={6}
                className="rounded-lg border px-3 py-2"
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => void applyConfig()}
                className="rounded-lg bg-[var(--kwoms-primary)] px-3 py-2 text-sm text-white"
              >
                Apply Configuration
              </button>
            </>
          ) : null}
        </div>
      </section>

      <section className="rounded-xl border bg-[var(--kwoms-surface)] p-6">
        <h2 className="text-lg font-semibold">Generate Monthly Obligations</h2>
        <div className="mt-3 flex flex-wrap gap-2">
          <input
            value={targetYear}
            onChange={(e) => setTargetYear(e.target.value)}
            placeholder="Year"
            className="rounded-lg border px-3 py-2"
          />
          <input
            value={targetMonth}
            onChange={(e) => setTargetMonth(e.target.value)}
            placeholder="Month"
            className="rounded-lg border px-3 py-2"
          />
          <button
            type="button"
            disabled={busy}
            onClick={() => void generateObligations()}
            className="rounded-lg bg-[var(--kwoms-primary)] px-3 py-2 text-sm text-white"
          >
            Generate
          </button>
        </div>
      </section>

      <section className="rounded-xl border bg-[var(--kwoms-surface)] p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">Membership Applications</h2>
            <p className="mt-1 text-xs text-[var(--kwoms-text-muted)]">
              Visitor submissions from the public membership application form.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <select
              aria-label="Filter membership applications by status"
              value={applicationFilter}
              onChange={(e) => {
                setLoading(true);
                setError(null);
                setApplicationFilter(e.target.value as ApplicationStatusFilter);
              }}
              className="rounded-lg border px-3 py-1.5 text-xs"
            >
              <option value="SUBMITTED">Pending (Submitted)</option>
              <option value="APPROVED">Approved</option>
              <option value="REJECTED">Rejected</option>
              <option value="ALL">All</option>
            </select>
            <button
              type="button"
              disabled={busy || loading}
              onClick={() => {
                setError(null);
                void refreshAll();
              }}
              className="rounded-lg border px-3 py-1.5 text-xs font-medium disabled:opacity-50"
            >
              Refresh
            </button>
          </div>
        </div>

        <div className="mt-4 space-y-3">
          {loading ? (
            <p className="text-sm text-[var(--kwoms-text-muted)]">Loading applications...</p>
          ) : applications.length === 0 ? (
            <p className="text-sm text-[var(--kwoms-text-muted)]">
              {applicationFilter === "SUBMITTED"
                ? "No pending membership applications."
                : "No membership applications found for this filter."}
            </p>
          ) : (
            applications.map((item) => (
              <div
                key={item.id}
                className="flex flex-col gap-3 rounded-lg border border-[var(--kwoms-border)] p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-medium">{item.applicantName}</p>
                      <StatusBadge
                        label={item.status}
                        tone={
                          item.status === "APPROVED"
                            ? "success"
                            : item.status === "REJECTED"
                              ? "danger"
                              : "warning"
                        }
                      />
                    </div>
                    <p className="text-xs text-[var(--kwoms-text-muted)]">
                      {item.phone} • {item.email ?? "No email"}
                      {item.occupation ? ` • ${item.occupation}` : ""}
                    </p>
                    {item.address ? (
                      <p className="text-xs text-[var(--kwoms-text-muted)]">
                        Address: {item.address}
                      </p>
                    ) : null}
                    {item.notes ? (
                      <p className="text-xs text-[var(--kwoms-text-muted)]">Notes: {item.notes}</p>
                    ) : null}
                    {item.reviewNotes ? (
                      <p className="text-xs text-[var(--kwoms-text-muted)]">
                        Review notes: {item.reviewNotes}
                      </p>
                    ) : null}
                    <p className="text-xs text-[var(--kwoms-text-muted)]">
                      Submitted:{" "}
                      {new Intl.DateTimeFormat("en-GB", {
                        timeZone: "Asia/Dhaka",
                        dateStyle: "medium",
                        timeStyle: "short",
                      }).format(new Date(item.createdAt))}
                    </p>
                  </div>

                  {item.status === "SUBMITTED" ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        aria-label={`Review notes for ${item.applicantName}`}
                        value={reviewNotesById[item.id] ?? ""}
                        onChange={(e) =>
                          setReviewNotesById((prev) => ({ ...prev, [item.id]: e.target.value }))
                        }
                        placeholder="Optional review notes"
                        className="rounded border px-2.5 py-1 text-xs"
                      />
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void reviewApplication(item.id, "APPROVE")}
                        className="rounded bg-[var(--kwoms-primary)] px-3 py-1 text-xs font-medium text-white disabled:opacity-50"
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void reviewApplication(item.id, "REJECT")}
                        className="rounded border px-3 py-1 text-xs font-medium disabled:opacity-50"
                      >
                        Reject
                      </button>
                    </div>
                  ) : null}
                </div>
              </div>
            ))
          )}
        </div>
      </section>

      <section className="rounded-xl border bg-[var(--kwoms-surface)] p-6">
        <h2 className="text-lg font-semibold">Members</h2>
        <ul className="mt-3 space-y-2 text-sm">
          {members.map((item) => (
            <li
              key={item.id}
              className="flex items-center justify-between rounded border px-3 py-2"
            >
              <span>
                {item.fullName} • {item.membershipId}
              </span>
              <div className="flex items-center gap-2">
                <StatusBadge
                  label={item.status}
                  tone={item.status === "ACTIVE" ? "success" : "neutral"}
                />
                {item.status === "ACTIVE" ? (
                  <>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void updateMemberStatus(item.id, "INACTIVE")}
                      className="rounded border px-2 py-1 text-xs"
                    >
                      Inactivate
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void updateMemberStatus(item.id, "LEFT")}
                      className="rounded border px-2 py-1 text-xs"
                    >
                      Mark Left
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void updateMemberStatus(item.id, "ACTIVE")}
                    className="rounded border px-2 py-1 text-xs"
                  >
                    Reactivate
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className="rounded-xl border bg-[var(--kwoms-surface)] p-6">
        <h2 className="text-lg font-semibold">Pending Contribution Payments</h2>
        <div className="mt-3 space-y-2">
          {payments
            .filter((item) => item.status === "PENDING")
            .map((item) => (
              <div
                key={item.id}
                className="flex flex-wrap items-center justify-between rounded border p-3"
              >
                <span className="text-sm">
                  BDT {item.amount} • {item.method}
                </span>
                <div className="flex gap-2">
                  {Number(item.amount) > 5000 ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void requestPaymentOtp(item.id)}
                      className="rounded border px-3 py-1 text-xs"
                    >
                      Request OTP
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void verifyPayment(item.id)}
                      className="rounded border px-3 py-1 text-xs"
                    >
                      Verify
                    </button>
                  )}
                </div>
                {paymentId === item.id && paymentChallengeId ? (
                  <div className="mt-2 flex w-full gap-2">
                    <input
                      value={paymentOtp}
                      onChange={(e) => setPaymentOtp(e.target.value)}
                      maxLength={6}
                      placeholder="6-digit OTP"
                      className="rounded border px-3 py-2"
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void verifyPayment(item.id, paymentChallengeId)}
                      className="rounded bg-[var(--kwoms-primary)] px-3 py-2 text-xs text-white"
                    >
                      Verify with OTP
                    </button>
                  </div>
                ) : null}
              </div>
            ))}
        </div>
      </section>
    </div>
  );
}
