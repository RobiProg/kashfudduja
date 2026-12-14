"use client";

import { useEffect, useState } from "react";
import { StatusBadge } from "@/components/StatusBadge";

interface FundItem {
  id: string;
  code: string;
  name: string;
  isZakat: boolean;
  status: string;
  openingBalance: string;
  totalCredits: string;
  totalDebits: string;
  balance: string;
}

interface CampaignItem {
  id: string;
  slug: string;
  title: string;
  fundName: string;
  status: string;
  targetAmount: string | null;
  confirmedInflow: string;
  confirmedExpense: string;
  remainingBalance: string;
}

interface ExpenseItem {
  id: string;
  fundName: string;
  category: string;
  description: string;
  expenseDate: string;
  amount: string;
  status: string;
  requiresCommitteeApproval: boolean;
}

interface AdminFinanceConsoleProps {
  csrfToken: string;
}

export function AdminFinanceConsole({ csrfToken }: AdminFinanceConsoleProps) {
  const [funds, setFunds] = useState<FundItem[]>([]);
  const [campaigns, setCampaigns] = useState<CampaignItem[]>([]);
  const [expenses, setExpenses] = useState<ExpenseItem[]>([]);
  const [fundCode, setFundCode] = useState("");
  const [fundName, setFundName] = useState("");
  const [expenseFundId, setExpenseFundId] = useState("");
  const [expenseDescription, setExpenseDescription] = useState("");
  const [expenseAmount, setExpenseAmount] = useState("");
  const [expenseDate, setExpenseDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function refreshAll() {
    const [fRes, cRes, eRes] = await Promise.all([
      fetch("/api/v1/funds?includeInactive=1", { credentials: "same-origin" }),
      fetch("/api/v1/campaigns", { credentials: "same-origin" }),
      fetch("/api/v1/expenses", { credentials: "same-origin" }),
    ]);

    if (fRes.ok) {
      const fBody = (await fRes.json()) as { items?: FundItem[] };
      const list = fBody.items ?? [];
      setFunds(list);
      if (list[0] && !expenseFundId) {
        setExpenseFundId(list[0].id);
      }
    }
    if (cRes.ok) {
      const cBody = (await cRes.json()) as { items?: CampaignItem[] };
      setCampaigns(cBody.items ?? []);
    }
    if (eRes.ok) {
      const eBody = (await eRes.json()) as { items?: ExpenseItem[] };
      setExpenses(eBody.items ?? []);
    }
  }

  useEffect(() => {
    let active = true;
    async function init() {
      const [fRes, cRes, eRes] = await Promise.all([
        fetch("/api/v1/funds?includeInactive=1", { credentials: "same-origin" }),
        fetch("/api/v1/campaigns", { credentials: "same-origin" }),
        fetch("/api/v1/expenses", { credentials: "same-origin" }),
      ]);
      if (!active) return;

      if (fRes.ok) {
        const fBody = (await fRes.json()) as { items?: FundItem[] };
        const list = fBody.items ?? [];
        if (active) {
          setFunds(list);
          if (list[0]) setExpenseFundId(list[0].id);
        }
      }
      if (cRes.ok) {
        const cBody = (await cRes.json()) as { items?: CampaignItem[] };
        if (active) setCampaigns(cBody.items ?? []);
      }
      if (eRes.ok) {
        const eBody = (await eRes.json()) as { items?: ExpenseItem[] };
        if (active) setExpenses(eBody.items ?? []);
      }
    }
    void init();
    return () => {
      active = false;
    };
  }, []);

  async function handleCreateFund(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const res = await fetch("/api/v1/funds", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "content-type": "application/json",
          "x-kwoms-csrf": csrfToken,
        },
        body: JSON.stringify({
          code: fundCode,
          name: fundName,
          isZakat: false,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
      if (!res.ok) {
        throw new Error(body.error?.message || "Failed to create permanent fund");
      }
      setFundCode("");
      setFundName("");
      setStatusMessage("Permanent fund created.");
      await refreshAll();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Failed to create fund");
    } finally {
      setBusy(false);
    }
  }

  async function handleRecordPendingExpense(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const res = await fetch("/api/v1/expenses", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "content-type": "application/json",
          "x-kwoms-csrf": csrfToken,
        },
        body: JSON.stringify({
          fundId: expenseFundId,
          category: "OPERATIONAL",
          description: expenseDescription,
          expenseDate,
          amount: expenseAmount,
          confirmImmediately: false,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
      if (!res.ok) {
        throw new Error(body.error?.message || "Failed to record expense");
      }
      setExpenseDescription("");
      setExpenseAmount("");
      setStatusMessage("Pending expense recorded (POL-06 anti-splitting verified).");
      await refreshAll();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Failed to record expense");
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

      <section className="rounded-xl border border-[var(--kwoms-border)] bg-[var(--kwoms-surface)] p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-[var(--kwoms-text)]">Permanent Funds</h2>
            <p className="text-xs text-[var(--kwoms-text-muted)]">
              Balances are derived directly from Opening Balances + Credits − Debits.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void refreshAll()}
            className="rounded-md border border-[var(--kwoms-border)] bg-[var(--kwoms-bg)] px-3 py-1.5 text-xs font-medium text-[var(--kwoms-text)]"
          >
            Refresh
          </button>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-[var(--kwoms-border)] text-xs text-[var(--kwoms-text-muted)]">
                <th className="py-2 pr-4">Code</th>
                <th className="py-2 pr-4">Fund</th>
                <th className="py-2 pr-4">Type</th>
                <th className="py-2 pr-4">Balance (BDT)</th>
                <th className="py-2">Status</th>
              </tr>
            </thead>
            <tbody>
              {funds.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-4 text-xs text-[var(--kwoms-text-muted)]">
                    No permanent funds found in the database yet.
                  </td>
                </tr>
              ) : (
                funds.map((fund) => (
                  <tr key={fund.id} className="border-b border-[var(--kwoms-border)]/60">
                    <td className="py-2.5 pr-4 font-mono text-xs">{fund.code}</td>
                    <td className="py-2.5 pr-4 font-medium">{fund.name}</td>
                    <td className="py-2.5 pr-4 text-xs">
                      {fund.isZakat ? "Zakat (Restricted)" : "Non-Zakat"}
                    </td>
                    <td className="py-2.5 pr-4 font-mono">{fund.balance}</td>
                    <td className="py-2.5">
                      <StatusBadge
                        label={fund.status}
                        tone={fund.status === "ACTIVE" ? "success" : "neutral"}
                      />
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <form onSubmit={handleCreateFund} className="mt-4 grid gap-3 sm:grid-cols-3">
          <input
            type="text"
            required
            placeholder="Code (e.g. EMERGENCY)"
            value={fundCode}
            onChange={(e) => setFundCode(e.target.value)}
            className="rounded-lg border border-[var(--kwoms-border)] bg-white px-3 py-2 text-sm"
          />
          <input
            type="text"
            required
            placeholder="Fund name"
            value={fundName}
            onChange={(e) => setFundName(e.target.value)}
            className="rounded-lg border border-[var(--kwoms-border)] bg-white px-3 py-2 text-sm"
          />
          <button
            type="submit"
            disabled={busy}
            className="rounded-lg bg-[var(--kwoms-primary)] px-4 py-2 text-sm font-medium text-white hover:bg-[var(--kwoms-primary-hover)] disabled:opacity-50"
          >
            Create Permanent Fund
          </button>
        </form>
      </section>

      <section className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-[var(--kwoms-border)] bg-[var(--kwoms-surface)] p-6">
          <h2 className="text-lg font-semibold text-[var(--kwoms-text)]">Campaigns</h2>
          <p className="mt-1 text-xs text-[var(--kwoms-text-muted)]">
            Every campaign belongs to one permanent fund without double-counting inflows.
          </p>
          <ul className="mt-4 space-y-2 text-sm">
            {campaigns.length === 0 ? (
              <li className="text-xs text-[var(--kwoms-text-muted)]">No campaigns created yet.</li>
            ) : (
              campaigns.map((camp) => (
                <li
                  key={camp.id}
                  className="flex items-center justify-between rounded-lg border border-[var(--kwoms-border)] bg-[var(--kwoms-bg)] px-3 py-2"
                >
                  <div>
                    <p className="font-medium text-[var(--kwoms-text)]">{camp.title}</p>
                    <p className="text-xs text-[var(--kwoms-text-muted)]">
                      {camp.fundName} • Net: BDT {camp.remainingBalance}
                    </p>
                  </div>
                  <StatusBadge label={camp.status} tone="neutral" />
                </li>
              ))
            )}
          </ul>
        </div>

        <div className="rounded-xl border border-[var(--kwoms-border)] bg-[var(--kwoms-surface)] p-6">
          <h2 className="text-lg font-semibold text-[var(--kwoms-text)]">
            Record Operational Expense (BDT 5,000 Cap)
          </h2>
          <form onSubmit={handleRecordPendingExpense} className="mt-4 space-y-3">
            <select
              required
              value={expenseFundId}
              onChange={(e) => setExpenseFundId(e.target.value)}
              className="w-full rounded-lg border border-[var(--kwoms-border)] bg-white px-3 py-2 text-sm"
            >
              <option value="">Select permanent fund</option>
              {funds.map((fund) => (
                <option key={fund.id} value={fund.id}>
                  {fund.name} (BDT {fund.balance})
                </option>
              ))}
            </select>
            <input
              type="text"
              required
              placeholder="Expense description"
              value={expenseDescription}
              onChange={(e) => setExpenseDescription(e.target.value)}
              className="w-full rounded-lg border border-[var(--kwoms-border)] bg-white px-3 py-2 text-sm"
            />
            <div className="grid gap-3 sm:grid-cols-2">
              <input
                type="date"
                required
                value={expenseDate}
                onChange={(e) => setExpenseDate(e.target.value)}
                className="rounded-lg border border-[var(--kwoms-border)] bg-white px-3 py-2 text-sm"
              />
              <input
                type="text"
                required
                placeholder="Amount (e.g. 1200.00)"
                value={expenseAmount}
                onChange={(e) => setExpenseAmount(e.target.value)}
                className="rounded-lg border border-[var(--kwoms-border)] bg-white px-3 py-2 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={busy || !expenseFundId}
              className="rounded-lg bg-[var(--kwoms-primary)] px-4 py-2 text-sm font-medium text-white hover:bg-[var(--kwoms-primary-hover)] disabled:opacity-50"
            >
              Save Pending Expense
            </button>
          </form>

          <ul className="mt-4 space-y-2 text-xs">
            {expenses.slice(0, 5).map((exp) => (
              <li
                key={exp.id}
                className="flex items-center justify-between rounded border border-[var(--kwoms-border)] px-3 py-2"
              >
                <span>
                  {exp.description} • BDT {exp.amount}
                </span>
                <StatusBadge
                  label={exp.status}
                  tone={exp.status === "CONFIRMED" ? "success" : "warning"}
                />
              </li>
            ))}
          </ul>
        </div>
      </section>
    </div>
  );
}
