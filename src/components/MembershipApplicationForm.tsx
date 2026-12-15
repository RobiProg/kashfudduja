"use client";

import { useState } from "react";

export function MembershipApplicationForm() {
  const [applicantName, setApplicantName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [address, setAddress] = useState("");
  const [occupation, setOccupation] = useState("");
  const [notes, setNotes] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch("/api/v1/membership-applications", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          applicantName,
          phone,
          email: email || null,
          address: address || null,
          occupation: occupation || null,
          notes: notes || null,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        error?: { message?: string };
      };
      if (!res.ok) {
        throw new Error(body.error?.message || "Unable to submit membership application");
      }
      setApplicantName("");
      setPhone("");
      setEmail("");
      setAddress("");
      setOccupation("");
      setNotes("");
      setMessage("Application submitted. An administrator will review it.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to submit application");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {error ? (
        <p role="alert" className="text-sm text-red-800">
          {error}
        </p>
      ) : null}
      {message ? <p className="text-sm text-emerald-900">{message}</p> : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="text-sm">
          Full name
          <input
            required
            value={applicantName}
            onChange={(e) => setApplicantName(e.target.value)}
            className="mt-1 w-full rounded-lg border border-[var(--kwoms-border)] bg-white px-3 py-2"
          />
        </label>
        <label className="text-sm">
          Phone
          <input
            required
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="01XXXXXXXXX"
            className="mt-1 w-full rounded-lg border border-[var(--kwoms-border)] bg-white px-3 py-2"
          />
        </label>
        <label className="text-sm">
          Email (optional)
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="mt-1 w-full rounded-lg border border-[var(--kwoms-border)] bg-white px-3 py-2"
          />
        </label>
        <label className="text-sm">
          Occupation (optional)
          <input
            value={occupation}
            onChange={(e) => setOccupation(e.target.value)}
            className="mt-1 w-full rounded-lg border border-[var(--kwoms-border)] bg-white px-3 py-2"
          />
        </label>
      </div>

      <label className="block text-sm">
        Address (optional)
        <textarea
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          rows={3}
          className="mt-1 w-full rounded-lg border border-[var(--kwoms-border)] bg-white px-3 py-2"
        />
      </label>
      <label className="block text-sm">
        Notes (optional)
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={3}
          className="mt-1 w-full rounded-lg border border-[var(--kwoms-border)] bg-white px-3 py-2"
        />
      </label>

      <button
        type="submit"
        disabled={busy}
        className="rounded-lg bg-[var(--kwoms-primary)] px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
      >
        Submit Application
      </button>
    </form>
  );
}
