import "server-only";

import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";

/**
 * Normalizes a Bangladesh or E.164 phone number into canonical `+8801XXXXXXXXX` / `+<digits>` form.
 */
export function normalizePhoneNumber(rawPhone: string): string {
  const cleaned = rawPhone.replace(/[\s\-()]/g, "").trim();

  if (/^01[3-9]\d{8}$/.test(cleaned)) {
    return `+88${cleaned}`;
  }
  if (/^8801[3-9]\d{8}$/.test(cleaned)) {
    return `+${cleaned}`;
  }
  if (/^\+8801[3-9]\d{8}$/.test(cleaned)) {
    return cleaned;
  }
  if (/^\+[1-9]\d{7,14}$/.test(cleaned)) {
    return cleaned;
  }

  throw new Error("Invalid phone number format");
}

/**
 * Generates a 6-digit numeric CSPRNG OTP string, preserving leading zeroes (POL-08).
 */
export function generateNumericOtp(): string {
  return randomInt(0, 1_000_000).toString().padStart(6, "0");
}

/**
 * Computes a keyed HMAC-SHA256 digest of an OTP challenge and code (POL-08).
 */
export function hashOtpCode(challengeId: string, code: string, hmacSecret: string): string {
  return createHmac("sha256", hmacSecret)
    .update(`kwoms-otp-v1:${challengeId}:${code}`, "utf8")
    .digest("hex");
}

/**
 * Constant-time OTP hash verification supporting zero-downtime HMAC secret rotation (POL-08).
 */
export function verifyOtpCodeHash(
  challengeId: string,
  candidateCode: string,
  expectedHashHex: string,
  primarySecret: string,
  previousSecret?: string,
): boolean {
  if (!/^\d{6}$/.test(candidateCode)) {
    return false;
  }

  const expectedBuf = Buffer.from(expectedHashHex, "hex");
  if (expectedBuf.length !== 32) {
    return false;
  }

  const primaryCandidate = Buffer.from(
    hashOtpCode(challengeId, candidateCode, primarySecret),
    "hex",
  );
  if (
    primaryCandidate.length === expectedBuf.length &&
    timingSafeEqual(primaryCandidate, expectedBuf)
  ) {
    return true;
  }

  if (previousSecret) {
    const previousCandidate = Buffer.from(
      hashOtpCode(challengeId, candidateCode, previousSecret),
      "hex",
    );
    if (
      previousCandidate.length === expectedBuf.length &&
      timingSafeEqual(previousCandidate, expectedBuf)
    ) {
      return true;
    }
  }

  return false;
}

/**
 * Generates an opaque 32-byte cryptographically random session token (POL-09).
 */
export function generateSessionToken(): string {
  return randomBytes(32).toString("base64url");
}

/**
 * Computes the SHA-256 hex digest of a session token for database storage (POL-09).
 */
export function hashSessionToken(rawToken: string): string {
  return createHash("sha256").update(rawToken, "utf8").digest("hex");
}

/**
 * Computes a keyed HMAC-SHA256 identifier hash so raw phone numbers and IPs are not stored in rate-limit tables.
 */
export function hashRateLimitIdentifier(scope: string, identifier: string, secret: string): string {
  return createHmac("sha256", secret)
    .update(`kwoms-rl-v1:${scope}:${identifier}`, "utf8")
    .digest("hex");
}
