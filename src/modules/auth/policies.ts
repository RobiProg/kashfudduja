import "server-only";

import type { SensitiveActionKey, UserRole } from "@/generated/prisma";

/**
 * Approved POL-08 OTP Policy (Option A, 2026-12-07).
 */
export const OTP_POLICY = {
  length: 6,
  validityMs: 5 * 60 * 1000,
  validityMinutes: 5,
  resendCooldownMs: 60 * 1000,
  resendCooldownSeconds: 60,
  maxSendsPerPhoneWindow: 3,
  phoneRateLimitWindowMs: 15 * 60 * 1000,
  maxSendsPerIpWindow: 10,
  ipRateLimitWindowMs: 15 * 60 * 1000,
  maxVerifyIpAttempts: 20,
  verifyIpWindowMs: 15 * 60 * 1000,
  maxAttempts: 5,
} as const;

/**
 * Approved POL-09 Session Policy (Option A, 2026-12-07).
 */
export const SESSION_POLICY: Record<
  UserRole,
  {
    idleTimeoutMs: number;
    absoluteLifetimeMs: number;
    maxConcurrentSessions: number;
  }
> = {
  ADMIN: {
    idleTimeoutMs: 30 * 60 * 1000,
    absoluteLifetimeMs: 12 * 60 * 60 * 1000,
    maxConcurrentSessions: 1,
  },
  MEMBER: {
    idleTimeoutMs: 24 * 60 * 60 * 1000,
    absoluteLifetimeMs: 7 * 24 * 60 * 60 * 1000,
    maxConcurrentSessions: 3,
  },
};

/**
 * Approved POL-10 Fresh-OTP Policy (10 minutes, action-bound, single-use, 2026-12-07).
 */
export const FRESH_OTP_POLICY = {
  validityMs: 10 * 60 * 1000,
  validityMinutes: 10,
} as const;

/**
 * Explicit 14-item sensitive-action catalogue preserved from docs/MILESTONE_2_APPROVAL_BRIEF.md (POL-10).
 */
export const SENSITIVE_ACTION_LABELS: Record<SensitiveActionKey, string> = {
  ADMIN_STANDARD_HANDOVER: "standard administrator handover",
  ADMIN_EMERGENCY_RECOVERY: "emergency administrator recovery",
  SETTINGS_SMS_UPDATE: "SMS or security settings update",
  AUDIT_LOG_EXPORT: "audit log export",
  EXPENSE_NEGATIVE_BALANCE_OVERRIDE: "negative-balance override expense confirmation",
  EXPENSE_COMMITTEE_CONFIRM: "committee-approved expense confirmation",
  FUND_TRANSFER_EXECUTE: "inter-fund transfer",
  LEDGER_ADJUSTMENT_CREATE: "ledger reversal or adjustment",
  OPENING_BALANCE_CREATE: "fund opening balance creation",
  REFUND_PROCESS: "refund processing",
  RECEIPT_OR_OFFLINE_OVERRIDE: "receipt reissue/cancellation or high-value offline override",
  CONTRIBUTION_CONFIG_UPDATE: "contribution fund or rate configuration update",
  PAYMENT_CONFIG_UPDATE: "payment method configuration update",
  BENEFICIARY_MEDIA_PUBLISH: "beneficiary media publication approval",
};
