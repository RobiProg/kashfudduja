import "server-only";

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import type { AuthSecurityEnv } from "@/lib/env/server";
import type { CookieSecurityConfig } from "@/lib/security/cookies";

export const CSRF_HEADER_NAME = "x-kwoms-csrf";

/**
 * Generates a session-bound HMAC-SHA256 signed CSRF token (TECH-03).
 * Format: `<nonceBase64Url>.<hmacHex>`
 */
export function createSignedCsrfToken(sessionId: string, csrfSecret: string): string {
  const nonce = randomBytes(16).toString("base64url");
  const signature = signCsrfNonce(sessionId, nonce, csrfSecret);
  return `${nonce}.${signature}`;
}

/**
 * Reuses the existing double-submit CSRF cookie during Server Component renders when it is valid
 * for the active session, preventing page renders from desynchronizing `x-kwoms-csrf` from the
 * browser's CSRF cookie.
 */
export function resolveServerPageCsrfToken(
  cookieCsrfToken: string | undefined,
  sessionId: string,
  csrfSecret: string,
): string {
  const trimmed = cookieCsrfToken?.trim();
  if (trimmed && verifySignedCsrfToken(trimmed, sessionId, csrfSecret)) {
    return trimmed;
  }
  return createSignedCsrfToken(sessionId, csrfSecret);
}

function signCsrfNonce(sessionId: string, nonce: string, csrfSecret: string): string {
  return createHmac("sha256", csrfSecret)
    .update(`kwoms-csrf-v1:${sessionId}:${nonce}`, "utf8")
    .digest("hex");
}

/**
 * Verifies a signed CSRF token against the active session ID using constant-time comparison.
 * Rejects unsigned tokens, malformed tokens, or tokens belonging to another session.
 */
export function verifySignedCsrfToken(
  token: string,
  sessionId: string,
  csrfSecret: string,
): boolean {
  const parts = token.split(".");
  if (parts.length !== 2) {
    return false;
  }
  const [nonce, sigHex] = parts;
  if (!nonce || !sigHex || !/^[a-f0-9]{64}$/i.test(sigHex)) {
    return false;
  }

  const expectedHex = signCsrfNonce(sessionId, nonce, csrfSecret);
  const providedBuf = Buffer.from(sigHex, "hex");
  const expectedBuf = Buffer.from(expectedHex, "hex");

  return providedBuf.length === expectedBuf.length && timingSafeEqual(providedBuf, expectedBuf);
}

export type OriginValidationResult =
  { valid: true; origin: string } | { valid: false; reason: string };

/**
 * Validates the request Origin against the exact server-configured origin allowlist (TECH-03).
 * Never trusts `Host` or `X-Forwarded-Host` headers blindly.
 */
export function validateRequestOrigin(
  request: NextRequest,
  env: AuthSecurityEnv,
): OriginValidationResult {
  const originHeader = request.headers.get("origin")?.trim();
  if (originHeader) {
    let parsedOrigin: string;
    try {
      parsedOrigin = new URL(originHeader).origin;
    } catch {
      return { valid: false, reason: "Malformed Origin header" };
    }

    if (!env.allowedOrigins.includes(parsedOrigin)) {
      return { valid: false, reason: "Origin is not in server allowlist" };
    }
    return { valid: true, origin: parsedOrigin };
  }

  const refererHeader = request.headers.get("referer")?.trim();
  if (refererHeader) {
    let parsedRefererOrigin: string;
    try {
      parsedRefererOrigin = new URL(refererHeader).origin;
    } catch {
      return { valid: false, reason: "Malformed Referer header" };
    }

    if (!env.allowedOrigins.includes(parsedRefererOrigin)) {
      return { valid: false, reason: "Referer origin is not in server allowlist" };
    }
    return { valid: true, origin: parsedRefererOrigin };
  }

  return { valid: false, reason: "Missing Origin header on state-changing request" };
}

export type CsrfValidationResult = { valid: true } | { valid: false; reason: string };

/**
 * Enforces both exact Origin allowlist validation and session-bound signed double-submit CSRF
 * verification on cookie-authenticated state-changing requests (FR-02-07, TECH-03).
 */
export function validateCsrfAndOrigin(
  request: NextRequest,
  sessionId: string,
  env: AuthSecurityEnv,
  cookieConfig: CookieSecurityConfig,
): CsrfValidationResult {
  const originCheck = validateRequestOrigin(request, env);
  if (!originCheck.valid) {
    return originCheck;
  }

  const cookieToken = request.cookies.get(cookieConfig.csrfCookieName)?.value?.trim();
  const headerToken = request.headers.get(CSRF_HEADER_NAME)?.trim();

  if (!cookieToken || !headerToken) {
    return { valid: false, reason: "Missing CSRF cookie or header" };
  }

  const cookieBuf = Buffer.from(cookieToken, "utf8");
  const headerBuf = Buffer.from(headerToken, "utf8");
  if (cookieBuf.length !== headerBuf.length || !timingSafeEqual(cookieBuf, headerBuf)) {
    return { valid: false, reason: "CSRF token mismatch" };
  }

  if (!verifySignedCsrfToken(headerToken, sessionId, env.csrfSigningSecret)) {
    return { valid: false, reason: "Invalid or cross-session CSRF signature" };
  }

  return { valid: true };
}
