-- KWOMS Migration 13: Email + Password Authentication & Re-Verification Support (POL-20)
-- Approved 2026-12-13 by Md Robi (Organization Owner & Technical Lead):
-- Adds normalized optional email and scrypt password_hash credentials on users alongside Phone + SMS OTP.

ALTER TABLE "users"
  ADD COLUMN "email" TEXT,
  ADD COLUMN "password_hash" TEXT,
  ADD COLUMN "password_updated_at" TIMESTAMPTZ(6);

-- Case-insensitive unique normalized email index when email is populated
CREATE UNIQUE INDEX "uq_users_email_lower"
  ON "users" (lower("email"))
  WHERE "email" IS NOT NULL;

ALTER TABLE "users"
  ADD CONSTRAINT "chk_users_email_normalized"
  CHECK (
    "email" IS NULL
    OR ("email" = lower(btrim("email")) AND length("email") >= 3)
  );

ALTER TABLE "users"
  ADD CONSTRAINT "chk_users_password_hash_pair"
  CHECK (
    ("password_hash" IS NULL AND "password_updated_at" IS NULL)
    OR (
      "password_hash" IS NOT NULL
      AND length(btrim("password_hash")) > 0
      AND "password_updated_at" IS NOT NULL
    )
  );
