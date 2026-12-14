"use client";

import { useEffect, useState } from "react";
import { StatusBadge } from "@/components/StatusBadge";

interface ObligationItem {
  id: string;
  obligationYear: number;
  obligationMonth: number;
  amountDue: string;
  amountPaid: string;
  status: string;
}

interface PaymentItem {
  id: string;
  amount: string;
  method: string;
  status: string;
  activeReceipt: { receiptNumber: string } | null;
  createdAt: string;
}

interface MemberContributionsConsoleProps {
  csrfToken: string;
}

export function MemberContributionsConsole({ csrfToken }: MemberContributionsConsoleProps) {
  const [obligations, setObligations] = useState<ObligationItem[]>([]);
  const [payments, setPayments] = useState<PaymentItem[]>([]);
  const [method, setMethod] = useState<"CASH" | "BANK_TRANSFER" | "MFS_OFFLINE">("CASH");
  const [amount, setAmount] = useState("");
  const [offlineReference, setOfflineReference] = useState("");
  const [proofFileId, setProofFileId] = useState("");
  const [targetMonths, setTargetMonths] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function refresh() {
    const [oRes, pRes] = await Promise.all([
      fetch("/api/v1/contributions/obligations", { credentials: "same-origin" }),
      fetch("/api/v1/contributions/payments", { credentials: "same-origin" }),
    ]);
    if (oRes.ok) {
      const body = (await oRes.json()) as { items?: ObligationItem[] };
      setObligations(body.items ?? []);
    }
    if (pRes.ok) {
      const body = (await pRes.json()) as { items?: PaymentItem[] };
      setPayments(body.items ?? []);
    }
  }

  useEffect(() => {
    let active = true;
    async function init() {
      const [oRes, pRes] = await Promise.all([
        fetch("/api/v1/contributions/obligations", { credentials: "same-origin" }),
        fetch("/api/v1/contributions/payments", { credentials: "same-origin" }),
      ]);
      if (!active) return;
      if (oRes.ok) {
        const body = (await oRes.json()) as { items?: ObligationItem[] };
        setObligations(body.items ?? []);
      }
      if (pRes.ok) {
        const body = (await pRes.json()) as { items?: PaymentItem[] };
        setPayments(body.items ?? []);
      }
    }
    void init();
    return () => {
      active = false;
    };
  }, []);

  async function handleRecord(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const targets = targetMonths
        .split(",")
        .map((entry) => entry.trim())
        .filter(Boolean)
        .map((entry, index) => {
          const match = /^(\d{4})-(\d{2})$/.exec(entry);
          if (!match) throw new Error("Target months must use YYYY-MM");
          return {
            targetYear: Number(match[1]),
            targetMonth: Number(match[2]),
            priorityOrder: index + 1,
          };
        });

      const res = await fetch("/api/v1/contributions/payments", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "content-type": "application/json",
          "x-kwoms-csrf": csrfToken,
        },
        body: JSON.stringify({
          method,
          amount,
          offlineReference: offlineReference || null,
          proofFileId: proofFileId || null,
          targets,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        error?: { message?: string };
      };
      if (!res.ok) {
        throw new Error(body.error?.message || "Unable to record contribution");
      }
      setAmount("");
      setOfflineReference("");
      setProofFileId("");
      setTargetMonths("");
      setMessage("Contribution payment recorded and awaiting administrator verification.");
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to record contribution");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-6">
      <div className="rounded-xl border border-[var(--kwoms-border)] bg-[var(--kwoms-surface)] p-6">
        <h2 className="text-lg font-semibold">My Monthly Obligations</h2>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b text-xs text-[var(--kwoms-text-muted)]">
                <th className="py-2">Month</th>
                <th className="py-2">Due</th>
                <th className="py-2">Paid</th>
                <th className="py-2">Status</th>
              </tr>
            </thead>
            <tbody>
              {obligations.map((item) => (
                <tr key={item.id} className="border-b">
                  <td className="py-2">
                    {item.obligationYear}-{String(item.obligationMonth).padStart(2, "0")}
                  </td>
                  <td className="py-2">BDT {item.amountDue}</td>
                  <td className="py-2">BDT {item.amountPaid}</td>
                  <td className="py-2">
                    <StatusBadge
                      label={item.status}
                      tone={item.status === "PAID" ? "success" : "neutral"}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="rounded-xl border border-[var(--kwoms-border)] bg-[var(--kwoms-surface)] p-6">
        <h2 className="text-lg font-semibold">Record Offline Contribution</h2>
        {error ? <p className="mt-2 text-sm text-red-800">{error}</p> : null}
        {message ? <p className="mt-2 text-sm text-emerald-900">{message}</p> : null}
        <form onSubmit={handleRecord} className="mt-4 grid gap-3 sm:grid-cols-2">
          <select
            value={method}
            onChange={(e) => setMethod(e.target.value as "CASH" | "BANK_TRANSFER" | "MFS_OFFLINE")}
            className="rounded-lg border px-3 py-2"
          >
            <option value="CASH">Cash</option>
            <option value="BANK_TRANSFER">Bank transfer</option>
            <option value="MFS_OFFLINE">MFS offline</option>
          </select>
          <input
            required
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="Amount (BDT)"
            className="rounded-lg border px-3 py-2"
          />
          <input
            value={offlineReference}
            onChange={(e) => setOfflineReference(e.target.value)}
            placeholder="Offline reference"
            className="rounded-lg border px-3 py-2"
          />
          <input
            value={proofFileId}
            onChange={(e) => setProofFileId(e.target.value)}
            placeholder="Proof file UUID"
            className="rounded-lg border px-3 py-2"
          />
          <input
            value={targetMonths}
            onChange={(e) => setTargetMonths(e.target.value)}
            placeholder="Target months: 2026-12, 2027-01"
            className="rounded-lg border px-3 py-2 sm:col-span-2"
          />
          <button
            type="submit"
            disabled={busy}
            className="rounded-lg bg-[var(--kwoms-primary)] px-4 py-2 text-sm font-medium text-white disabled:opacity-50 sm:col-span-2"
          >
            Record Contribution
          </button>
        </form>
      </div>

      <div className="rounded-xl border border-[var(--kwoms-border)] bg-[var(--kwoms-surface)] p-6">
        <h2 className="text-lg font-semibold">Payment History</h2>
        <ul className="mt-3 space-y-2 text-sm">
          {payments.map((item) => (
            <li
              key={item.id}
              className="flex items-center justify-between rounded border px-3 py-2"
            >
              <span>
                BDT {item.amount} • {item.method}
                {item.activeReceipt ? ` • ${item.activeReceipt.receiptNumber}` : ""}
              </span>
              <StatusBadge
                label={item.status}
                tone={item.status === "VERIFIED" ? "success" : "neutral"}
              />
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
