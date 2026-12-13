-- KWOMS Milestone 2 Migration 11: Neon RateLimitRecord (TECH-09 Option B) & Action-Bound Single-Use OTP (POL-10)
-- Approved 2026-12-07 via docs/KWOMS_Milestone_2_Owner_Approval_Handoff.md.

-- =============================================================================
-- 1. SensitiveActionKey Enum & OtpChallenge Action Binding (POL-10)
-- =============================================================================

CREATE TYPE "SensitiveActionKey" AS ENUM (
  'ADMIN_STANDARD_HANDOVER',
  'ADMIN_EMERGENCY_RECOVERY',
  'SETTINGS_SMS_UPDATE',
  'AUDIT_LOG_EXPORT',
  'EXPENSE_NEGATIVE_BALANCE_OVERRIDE',
  'EXPENSE_COMMITTEE_CONFIRM',
  'FUND_TRANSFER_EXECUTE',
  'LEDGER_ADJUSTMENT_CREATE',
  'OPENING_BALANCE_CREATE',
  'REFUND_PROCESS',
  'RECEIPT_OR_OFFLINE_OVERRIDE',
  'CONTRIBUTION_CONFIG_UPDATE',
  'PAYMENT_CONFIG_UPDATE',
  'BENEFICIARY_MEDIA_PUBLISH'
);

ALTER TABLE "otp_challenges"
  ADD COLUMN "session_id" UUID,
  ADD COLUMN "sensitive_action" "SensitiveActionKey",
  ADD COLUMN "action_resource_id" TEXT;

ALTER TABLE "otp_challenges"
  ADD CONSTRAINT "otp_challenges_session_id_fkey"
  FOREIGN KEY ("session_id") REFERENCES "auth_sessions"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "otp_challenges_user_id_session_id_sensitive_action_status_idx"
  ON "otp_challenges" ("user_id", "session_id", "sensitive_action", "status");

ALTER TABLE "otp_challenges"
  ADD CONSTRAINT "chk_otp_challenges_action_binding"
  CHECK (
    (
      "purpose" <> 'SENSITIVE_ACTION'::"OtpPurpose"
      OR ("session_id" IS NOT NULL AND "sensitive_action" IS NOT NULL)
    )
    AND (
      "purpose" <> 'LOGIN'::"OtpPurpose"
      OR "sensitive_action" IS NULL
    )
    AND (
      "status" <> 'VERIFIED'::"OtpChallengeStatus"
      OR ("verified_at" IS NOT NULL AND "consumed_at" IS NULL)
    )
    AND (
      "status" <> 'CONSUMED'::"OtpChallengeStatus"
      OR ("verified_at" IS NOT NULL AND "consumed_at" IS NOT NULL)
    )
  );

-- =============================================================================
-- 2. Neon-Backed RateLimitRecord Table (TECH-09 Option B)
-- =============================================================================

CREATE TABLE "rate_limit_records" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "scope" TEXT NOT NULL,
  "identifier_hash" TEXT NOT NULL,
  "window_start" TIMESTAMPTZ(6) NOT NULL,
  "window_expires_at" TIMESTAMPTZ(6) NOT NULL,
  "hit_count" INTEGER NOT NULL DEFAULT 1,
  "blocked_until" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,

  CONSTRAINT "rate_limit_records_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "chk_rate_limit_records_bounds" CHECK (
    length(btrim("scope")) > 0
    AND length(btrim("identifier_hash")) > 0
    AND "hit_count" > 0
    AND "window_expires_at" > "window_start"
  )
);

CREATE UNIQUE INDEX "rate_limit_records_scope_identifier_hash_window_start_key"
  ON "rate_limit_records" ("scope", "identifier_hash", "window_start");

CREATE INDEX "rate_limit_records_window_expires_at_idx"
  ON "rate_limit_records" ("window_expires_at");
