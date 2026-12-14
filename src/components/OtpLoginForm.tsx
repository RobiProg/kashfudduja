"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";

interface ApiErrorPayload {
  error?: {
    code?: string;
    message?: string;
  };
}

export function OtpLoginForm() {
  const router = useRouter();
  const [mode, setMode] = useState<"password" | "otp">("password");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [step, setStep] = useState<"phone" | "otp">("phone");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  function completeSignIn(role?: string) {
    const destination = role === "ADMIN" ? "/admin" : "/member";
    router.push(destination);
    router.refresh();
  }

  async function handlePasswordLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setErrorMessage(null);
    setStatusMessage(null);

    try {
      const response = await fetch("/api/v1/auth/login/password", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, password }),
      });

      const body = (await response.json().catch(() => ({}))) as ApiErrorPayload & {
        user?: { role?: string };
      };
      if (!response.ok) {
        throw new Error(body.error?.message || "Invalid email or password");
      }

      completeSignIn(body.user?.role);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Sign in failed");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRequestOtp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setErrorMessage(null);
    setStatusMessage(null);

    try {
      const response = await fetch("/api/v1/auth/otp/request", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ purpose: "LOGIN", phone }),
      });

      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as ApiErrorPayload;
        throw new Error(body.error?.message || "Unable to send verification code");
      }

      setStep("otp");
      setStatusMessage(
        "If an active account matches that phone number, a 6-digit verification code has been dispatched (valid for 5 minutes).",
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Failed to request OTP");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleVerifyOtp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setErrorMessage(null);

    try {
      const response = await fetch("/api/v1/auth/otp/verify", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ purpose: "LOGIN", phone, code }),
      });

      const body = (await response.json().catch(() => ({}))) as ApiErrorPayload & {
        user?: { role?: string };
      };
      if (!response.ok) {
        throw new Error(body.error?.message || "Invalid or expired verification code");
      }

      completeSignIn(body.user?.role);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Verification failed");
    } finally {
      setSubmitting(false);
    }
  }

  function switchMode(nextMode: "password" | "otp") {
    setMode(nextMode);
    setErrorMessage(null);
    setStatusMessage(null);
  }

  return (
    <div className="mx-auto max-w-md rounded-xl border border-[var(--kwoms-border)] bg-[var(--kwoms-surface)] p-6 shadow-xs sm:p-8">
      <h1 className="text-xl font-semibold text-[var(--kwoms-text)]">Sign in to KWOMS</h1>
      <p className="mt-2 text-sm text-[var(--kwoms-text-muted)]">
        Use your registered Email &amp; Password or Phone SMS OTP.
      </p>

      <div
        role="tablist"
        aria-label="Sign-in method"
        className="mt-5 grid grid-cols-2 rounded-lg border border-[var(--kwoms-border)] bg-[var(--kwoms-bg)] p-1 text-xs font-medium"
      >
        <button
          type="button"
          role="tab"
          aria-selected={mode === "password"}
          onClick={() => switchMode("password")}
          className={`rounded-md px-3 py-1.5 transition-colors ${
            mode === "password"
              ? "bg-[var(--kwoms-surface)] text-[var(--kwoms-text)] shadow-xs"
              : "text-[var(--kwoms-text-muted)]"
          }`}
        >
          Email &amp; Password
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "otp"}
          onClick={() => switchMode("otp")}
          className={`rounded-md px-3 py-1.5 transition-colors ${
            mode === "otp"
              ? "bg-[var(--kwoms-surface)] text-[var(--kwoms-text)] shadow-xs"
              : "text-[var(--kwoms-text-muted)]"
          }`}
        >
          Phone OTP
        </button>
      </div>

      {errorMessage ? (
        <div
          role="alert"
          className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-900"
        >
          {errorMessage}
        </div>
      ) : null}

      {statusMessage ? (
        <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-900">
          {statusMessage}
        </div>
      ) : null}

      {mode === "password" ? (
        <form onSubmit={handlePasswordLogin} className="mt-6 space-y-4">
          <div>
            <label
              htmlFor="kwoms-login-email"
              className="block text-sm font-medium text-[var(--kwoms-text)]"
            >
              Email address <span className="text-red-700">*</span>
            </label>
            <input
              id="kwoms-login-email"
              type="email"
              required
              autoComplete="email"
              placeholder="admin@kwoms.local"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-[var(--kwoms-border)] bg-white px-3 py-2 text-sm text-[var(--kwoms-text)]"
            />
          </div>

          <div>
            <label
              htmlFor="kwoms-login-password"
              className="block text-sm font-medium text-[var(--kwoms-text)]"
            >
              Password <span className="text-red-700">*</span>
            </label>
            <input
              id="kwoms-login-password"
              type="password"
              required
              autoComplete="current-password"
              placeholder="••••••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-[var(--kwoms-border)] bg-white px-3 py-2 text-sm text-[var(--kwoms-text)]"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-lg bg-[var(--kwoms-primary)] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[var(--kwoms-primary-hover)] disabled:opacity-50"
          >
            {submitting ? "Signing in..." : "Sign in"}
          </button>
        </form>
      ) : step === "phone" ? (
        <form onSubmit={handleRequestOtp} className="mt-6 space-y-4">
          <div>
            <label
              htmlFor="kwoms-login-phone"
              className="block text-sm font-medium text-[var(--kwoms-text)]"
            >
              Phone number <span className="text-red-700">*</span>
            </label>
            <input
              id="kwoms-login-phone"
              type="tel"
              required
              autoComplete="tel"
              placeholder="+8801XXXXXXXXX or 01XXXXXXXXX"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-[var(--kwoms-border)] bg-white px-3 py-2 text-sm text-[var(--kwoms-text)]"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-lg bg-[var(--kwoms-primary)] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[var(--kwoms-primary-hover)] disabled:opacity-50"
          >
            {submitting ? "Sending code..." : "Send OTP Code"}
          </button>
        </form>
      ) : (
        <form onSubmit={handleVerifyOtp} className="mt-6 space-y-4">
          <div>
            <label
              htmlFor="kwoms-login-code"
              className="block text-sm font-medium text-[var(--kwoms-text)]"
            >
              6-digit verification code <span className="text-red-700">*</span>
            </label>
            <input
              id="kwoms-login-code"
              type="text"
              inputMode="numeric"
              pattern="\d{6}"
              maxLength={6}
              required
              autoComplete="one-time-code"
              placeholder="000000"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-[var(--kwoms-border)] bg-white px-3 py-2 text-sm tracking-widest text-[var(--kwoms-text)]"
            />
          </div>

          <div className="flex flex-wrap gap-3">
            <button
              type="submit"
              disabled={submitting}
              className="flex-1 rounded-lg bg-[var(--kwoms-primary)] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[var(--kwoms-primary-hover)] disabled:opacity-50"
            >
              {submitting ? "Verifying..." : "Verify & Sign in"}
            </button>
            <button
              type="button"
              onClick={() => {
                setStep("phone");
                setCode("");
                setErrorMessage(null);
              }}
              className="rounded-lg border border-[var(--kwoms-border)] px-3 py-2 text-sm font-medium text-[var(--kwoms-text)] hover:bg-[var(--kwoms-bg)]"
            >
              Change phone
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
