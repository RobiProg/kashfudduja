import "server-only";

import {
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  scrypt,
  timingSafeEqual,
} from "node:crypto";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 64;

/**
 * Normalizes an email address into trimmed lowercase form (`POL-20`).
 */
export function normalizeEmailAddress(rawEmail: string): string {
  const normalized = rawEmail.trim().toLowerCase();
  if (!normalized || normalized.length > 254 || !EMAIL_PATTERN.test(normalized)) {
    throw new Error("Invalid email address format");
  }
  return normalized;
}

function deriveScryptKey(
  password: string,
  saltHex: string,
  n: number,
  r: number,
  p: number,
  keyLen: number,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, Buffer.from(saltHex, "hex"), keyLen, { N: n, r, p }, (err, derivedKey) => {
      if (err) {
        reject(err);
      } else {
        resolve(derivedKey);
      }
    });
  });
}

/**
 * Hashes a user password with per-password random 16-byte salt and `scrypt` (`POL-20`).
 */
export async function hashPassword(password: string): Promise<string> {
  if (password.length < 10 || password.length > 128) {
    throw new Error("Password must be between 10 and 128 characters");
  }
  const saltHex = randomBytes(16).toString("hex");
  const key = await deriveScryptKey(password, saltHex, SCRYPT_N, SCRYPT_R, SCRYPT_P, SCRYPT_KEYLEN);
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${saltHex}$${key.toString("hex")}`;
}

/**
 * Verifies a candidate password against a stored `scrypt` digest in constant time (`POL-20`).
 */
export async function verifyPasswordHash(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") {
    return false;
  }

  const n = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  const saltHex = parts[4];
  const expectedHex = parts[5];

  if (
    !Number.isInteger(n) ||
    !Number.isInteger(r) ||
    !Number.isInteger(p) ||
    !saltHex ||
    !expectedHex
  ) {
    return false;
  }

  const expectedBuf = Buffer.from(expectedHex, "hex");
  const derivedBuf = await deriveScryptKey(password, saltHex, n, r, p, expectedBuf.length);
  return derivedBuf.length === expectedBuf.length && timingSafeEqual(derivedBuf, expectedBuf);
}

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
