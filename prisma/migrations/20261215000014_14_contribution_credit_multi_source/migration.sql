-- KWOMS Migration 14: Allow multiple contribution credits per source payment.
-- Reserved future-target credit and untargeted excess credit are distinct records.

DROP INDEX "contribution_credits_source_payment_id_key";
DROP INDEX "contribution_credits_member_id_source_payment_id_key";

CREATE INDEX "contribution_credits_source_payment_id_idx"
  ON "contribution_credits"("source_payment_id");

CREATE INDEX "contribution_credits_member_id_source_payment_id_idx"
  ON "contribution_credits"("member_id", "source_payment_id");
