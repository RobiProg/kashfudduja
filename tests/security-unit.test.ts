import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { parseAuthSecurityEnv } from "@/lib/env/server";
import { resolveCookieSecurityConfig } from "@/lib/security/cookies";
import {
  generateNumericOtp,
  generateSessionToken,
  hashOtpCode,
  hashPassword,
  hashSessionToken,
  normalizeEmailAddress,
  normalizePhoneNumber,
  verifyOtpCodeHash,
  verifyPasswordHash,
} from "@/lib/security/crypto";
import {
  createSignedCsrfToken,
  CSRF_HEADER_NAME,
  resolveServerPageCsrfToken,
  validateCsrfAndOrigin,
  verifySignedCsrfToken,
} from "@/lib/security/csrf";
import { recordAuditEvent } from "@/modules/audit/audit-service";
import { renderOtpSmsMessage, SandboxSmsProvider } from "@/modules/notifications/sms-provider";
import { proxy } from "@/proxy";

const baseDevEnv = {
  NODE_ENV: "test",
  APP_ENV: "development",
  NEXT_PUBLIC_APP_URL: "http://localhost:3000",
  DATABASE_URL: "postgresql://user:pass@ep-pooler.aws.neon.tech/kwoms_dev?sslmode=require",
  DATABASE_URL_UNPOOLED: "postgresql://user:pass@ep-direct.aws.neon.tech/kwoms_dev?sslmode=require",
  AUTH_COOKIE_SECRET: "dev-cookie-secret-at-least-32-characters-long",
};

const basePreviewEnv = {
  NODE_ENV: "production",
  APP_ENV: "preview",
  NEXT_PUBLIC_APP_URL: "https://preview.kwoms.example.org",
  DATABASE_URL: "postgresql://user:pass@ep-pooler.aws.neon.tech/kwoms_prev?sslmode=require",
  DATABASE_URL_UNPOOLED:
    "postgresql://user:pass@ep-direct.aws.neon.tech/kwoms_prev?sslmode=require",
  AUTH_COOKIE_SECRET: "preview-cookie-secret-at-least-32-chars",
  OTP_HMAC_SECRET: "preview-otp-hmac-secret-at-least-32-chars",
  CSRF_SIGNING_SECRET: "preview-csrf-signing-secret-at-least-32-chars",
};

describe("Milestone 2 security primitives (POL-08, POL-09, POL-12, TECH-03)", () => {
  it("normalizes Bangladesh phone numbers and generates 6-digit OTPs preserving leading zeroes", () => {
    expect(normalizePhoneNumber("01712345678")).toBe("+8801712345678");
    expect(normalizePhoneNumber("8801712-345678")).toBe("+8801712345678");
    expect(normalizePhoneNumber("+880 1812 345 678")).toBe("+8801812345678");

    for (let i = 0; i < 50; i++) {
      const code = generateNumericOtp();
      expect(code).toMatch(/^\d{6}$/);
      expect(code).toHaveLength(6);
    }

    const challengeId = "11111111-1111-4111-8111-111111111111";
    const oldSecret = "old-otp-hmac-secret-at-least-32-characters";
    const newSecret = "new-otp-hmac-secret-at-least-32-characters";
    const leadingZeroCode = "004219";

    const hash = hashOtpCode(challengeId, leadingZeroCode, oldSecret);
    expect(hash).not.toContain(leadingZeroCode);
    expect(verifyOtpCodeHash(challengeId, leadingZeroCode, hash, newSecret, oldSecret)).toBe(true);
    expect(verifyOtpCodeHash(challengeId, "004218", hash, newSecret, oldSecret)).toBe(false);
    expect(verifyOtpCodeHash(challengeId, "4219", hash, newSecret, oldSecret)).toBe(false);
  });

  it("hashes 32-byte session tokens with SHA-256", () => {
    const raw = generateSessionToken();
    const hash = hashSessionToken(raw);
    expect(raw.length).toBeGreaterThanOrEqual(40);
    expect(hash).toMatch(/^[a-f0-9]{64}$/);
    expect(hash).not.toContain(raw);
  });

  it("enforces strict preview/production cookie, HTTPS, secret, and sandbox rules", () => {
    const previewParsed = parseAuthSecurityEnv(basePreviewEnv);
    const previewCookies = resolveCookieSecurityConfig(previewParsed);
    expect(previewCookies.sessionCookieName).toBe("__Host-kwoms_session");
    expect(previewCookies.csrfCookieName).toBe("__Host-kwoms_csrf");
    expect(previewCookies.secure).toBe(true);
    expect(previewParsed.smsProviderMode).toBe("disabled");

    const devParsed = parseAuthSecurityEnv(baseDevEnv);
    const devCookies = resolveCookieSecurityConfig(devParsed);
    expect(devCookies.sessionCookieName).toBe("kwoms_dev_session");
    expect(devCookies.secure).toBe(false);

    expect(() =>
      parseAuthSecurityEnv({
        ...basePreviewEnv,
        SMS_PROVIDER_MODE: "sandbox",
      }),
    ).toThrow(/prohibited/i);

    expect(() =>
      parseAuthSecurityEnv({
        ...basePreviewEnv,
        ALLOWED_ORIGINS: "*",
      }),
    ).toThrow(/Wildcard/i);

    expect(() =>
      parseAuthSecurityEnv({
        ...basePreviewEnv,
        OTP_HMAC_SECRET: undefined,
      }),
    ).toThrow(/OTP_HMAC_SECRET/i);
  });

  it("enforces session-bound signed CSRF tokens and exact Origin allowlist (TECH-03)", () => {
    const env = parseAuthSecurityEnv(basePreviewEnv);
    const cookies = resolveCookieSecurityConfig(env);
    const sessionA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const sessionB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

    const signedA = createSignedCsrfToken(sessionA, env.csrfSigningSecret);
    expect(verifySignedCsrfToken(signedA, sessionA, env.csrfSigningSecret)).toBe(true);
    expect(verifySignedCsrfToken(signedA, sessionB, env.csrfSigningSecret)).toBe(false);
    expect(verifySignedCsrfToken("unsigned.token", sessionA, env.csrfSigningSecret)).toBe(false);

    const validRequest = new NextRequest("https://preview.kwoms.example.org/api/v1/auth/logout", {
      method: "POST",
      headers: {
        origin: "https://preview.kwoms.example.org",
        [CSRF_HEADER_NAME]: signedA,
        cookie: `${cookies.csrfCookieName}=${signedA}`,
      },
    });
    expect(validateCsrfAndOrigin(validRequest, sessionA, env, cookies)).toEqual({ valid: true });

    const crossOriginRequest = new NextRequest(
      "https://preview.kwoms.example.org/api/v1/auth/logout",
      {
        method: "POST",
        headers: {
          origin: "https://evil.example.com",
          [CSRF_HEADER_NAME]: signedA,
          cookie: `${cookies.csrfCookieName}=${signedA}`,
        },
      },
    );
    expect(validateCsrfAndOrigin(crossOriginRequest, sessionA, env, cookies).valid).toBe(false);

    const unsignedEqualRequest = new NextRequest(
      "https://preview.kwoms.example.org/api/v1/auth/logout",
      {
        method: "POST",
        headers: {
          origin: "https://preview.kwoms.example.org",
          [CSRF_HEADER_NAME]: "plain-unsigned-token",
          cookie: `${cookies.csrfCookieName}=plain-unsigned-token`,
        },
      },
    );
    expect(validateCsrfAndOrigin(unsignedEqualRequest, sessionA, env, cookies).valid).toBe(false);
  });

  it("blocks SandboxSmsProvider in preview/production and renders approved templates (POL-12)", () => {
    expect(() => new SandboxSmsProvider("production")).toThrow(/prohibited/i);
    expect(() => new SandboxSmsProvider("preview")).toThrow(/prohibited/i);

    const msg = renderOtpSmsMessage({
      toPhone: "+8801700000001",
      purpose: "LOGIN",
      code: "001234",
      expiresInMinutes: 5,
    });
    expect(msg).toContain("001234");
    expect(msg).toContain("5 minutes");
  });

  it("redacts OTP, token, and secret keys from audit metadata (FR-17-02, BR-58)", async () => {
    let capturedData: Record<string, unknown> | undefined;
    const mockDb = {
      auditLog: {
        create: async (args: { data: Record<string, unknown> }) => {
          capturedData = args.data;
          return args.data;
        },
      },
    };

    await recordAuditEvent(mockDb as never, {
      action: "TEST_REDACTION",
      entityType: "OtpChallenge",
      metadata: {
        safeField: "ok",
        otpCode: "123456",
        nested: {
          sessionToken: "raw-secret-token",
          purpose: "LOGIN",
        },
      },
    });

    const meta = capturedData?.metadata as Record<string, unknown>;
    expect(meta.safeField).toBe("ok");
    expect(meta.otpCode).toBe("[REDACTED]");
    expect((meta.nested as Record<string, unknown>).sessionToken).toBe("[REDACTED]");
    expect((meta.nested as Record<string, unknown>).purpose).toBe("LOGIN");
  });

  it("propagates x-request-id and enforces coarse edge auth burst shield in proxy.ts (C-03, TECH-09)", async () => {
    const healthRes = proxy(new NextRequest("http://localhost:3000/api/v1/health"));
    expect(healthRes.status).toBe(200);
    expect(healthRes.headers.get("x-request-id")).toBeTruthy();

    for (let i = 0; i < 40; i += 1) {
      const ok = proxy(
        new NextRequest("http://localhost:3000/api/v1/auth/me", {
          headers: { "x-forwarded-for": "198.51.100.77" },
        }),
      );
      expect(ok.status).toBe(200);
    }

    const blocked = proxy(
      new NextRequest("http://localhost:3000/api/v1/auth/me", {
        headers: { "x-forwarded-for": "198.51.100.77" },
      }),
    );
    expect(blocked.status).toBe(429);
    const body = (await blocked.json()) as { error: { code: string } };
    expect(body.error.code).toBe("EDGE_RATE_LIMIT_EXCEEDED");
  });

  it("normalizes email and hashes/verifies passwords using scrypt in constant time (POL-20)", async () => {
    expect(normalizeEmailAddress("  Admin@Example.ORG ")).toBe("admin@example.org");
    expect(() => normalizeEmailAddress("not-an-email")).toThrow(/Invalid email/i);
    await expect(hashPassword("short")).rejects.toThrow(/10 and 128/i);

    const digest = await hashPassword("KwomsStrongPass!2026");
    expect(digest.startsWith("scrypt$")).toBe(true);
    expect(await verifyPasswordHash("KwomsStrongPass!2026", digest)).toBe(true);
    expect(await verifyPasswordHash("WrongPassword!2026", digest)).toBe(false);
    expect(await verifyPasswordHash("KwomsStrongPass!2026", "malformed")).toBe(false);
  });

  it("reuses a valid CSRF cookie token during server page renders so double-submit CSRF stays in sync", () => {
    const secret = "csrf-signing-secret-at-least-32-characters";
    const sessionId = "session-1111";
    const existingCookieToken = createSignedCsrfToken(sessionId, secret);

    expect(resolveServerPageCsrfToken(existingCookieToken, sessionId, secret)).toBe(
      existingCookieToken,
    );

    const rotatedForMissing = resolveServerPageCsrfToken(undefined, sessionId, secret);
    expect(verifySignedCsrfToken(rotatedForMissing, sessionId, secret)).toBe(true);

    const otherSessionToken = createSignedCsrfToken("session-2222", secret);
    const rotatedForMismatch = resolveServerPageCsrfToken(otherSessionToken, sessionId, secret);
    expect(rotatedForMismatch).not.toBe(otherSessionToken);
    expect(verifySignedCsrfToken(rotatedForMismatch, sessionId, secret)).toBe(true);
  });
});
