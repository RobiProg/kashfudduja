-- KWOMS Milestone 1 Migration 10: Partial Unique Indexes, Exclusion Constraints, CHECKs, and Triggers
-- Strictly targets Milestone 1 (Migrations 01-09) tables. No deferred M5/M6 objects.
-- Reflects approved POL-04 (1:1 AssistanceRecord -> Expense), POL-05 (mandatory committee approval
-- evidence file on all refunds and all committee-approved expenses incl. beneficiary assistance),
-- POL-07 (conditional M1 baseline), and POL-14A (1..many receipts, max 1 ACTIVE).

-- =============================================================================
-- 1. PostgreSQL Extensions & SystemSettingHistory Non-Overlap (btree_gist)
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS btree_gist;

ALTER TABLE "system_setting_history"
  ADD CONSTRAINT "chk_system_setting_history_range"
  CHECK ("effective_to" IS NULL OR "effective_to" > "effective_from");

ALTER TABLE "system_setting_history"
  ADD CONSTRAINT "excl_system_setting_history_non_overlapping"
  EXCLUDE USING gist (
    "setting_id" WITH =,
    tstzrange("effective_from", COALESCE("effective_to", 'infinity'::timestamptz), '[)') WITH &&
  );

-- =============================================================================
-- 2. Partial Unique Indexes (M01-M09 Tables Only)
-- =============================================================================

-- Exactly one active administrator in V1 (BR-04, FR-17-07)
CREATE UNIQUE INDEX "uq_single_active_admin"
  ON "users" ("role")
  WHERE "role" = 'ADMIN'::"UserRole" AND "status" = 'ACTIVE'::"UserStatus";

-- At most one ACTIVE receipt per donation or contribution payment (POL-14A)
CREATE UNIQUE INDEX "uq_active_receipt_donation"
  ON "receipts" ("donation_id")
  WHERE "status" = 'ACTIVE'::"ReceiptStatus" AND "donation_id" IS NOT NULL;

CREATE UNIQUE INDEX "uq_active_receipt_contribution"
  ON "receipts" ("contribution_payment_id")
  WHERE "status" = 'ACTIVE'::"ReceiptStatus" AND "contribution_payment_id" IS NOT NULL;

-- Gateway-fee expense source partial unique indexes (POL-03A schema boundary)
CREATE UNIQUE INDEX "uq_expense_gateway_fee_donation"
  ON "expenses" ("source_donation_id")
  WHERE "source_donation_id" IS NOT NULL;

CREATE UNIQUE INDEX "uq_expense_gateway_fee_contribution"
  ON "expenses" ("source_contribution_payment_id")
  WHERE "source_contribution_payment_id" IS NOT NULL;

-- Unique provider session per provider when session ID is populated
CREATE UNIQUE INDEX "uq_payment_attempt_provider_session"
  ON "payment_attempts" ("provider", "provider_session_id")
  WHERE "provider_session_id" IS NOT NULL;

-- Contribution reminder deduplication (BR-33, FR-15-04)
CREATE UNIQUE INDEX "uq_notification_deliveries_reminder_dedupe"
  ON "notification_deliveries" ("member_id", "obligation_id", "channel", "reminder_cycle")
  WHERE "member_id" IS NOT NULL AND "obligation_id" IS NOT NULL AND "reminder_cycle" IS NOT NULL;

-- =============================================================================
-- 3. Table-Level CHECK Constraints
-- =============================================================================

ALTER TABLE "otp_challenges"
  ADD CONSTRAINT "chk_otp_challenges_bounds"
  CHECK (
    "attempt_count" >= 0
    AND "max_attempts" > 0
    AND "attempt_count" <= "max_attempts"
    AND "expires_at" > "created_at"
  );

ALTER TABLE "auth_sessions"
  ADD CONSTRAINT "chk_auth_sessions_expiry_order"
  CHECK ("idle_expires_at" <= "absolute_expires_at");

ALTER TABLE "admin_handover_records"
  ADD CONSTRAINT "chk_admin_handover_distinct_admins"
  CHECK ("from_admin_user_id" <> "to_admin_user_id");

ALTER TABLE "files"
  ADD CONSTRAINT "chk_files_non_negative_size"
  CHECK ("size_bytes" >= 0);

ALTER TABLE "campaigns"
  ADD CONSTRAINT "chk_campaigns_target_and_dates"
  CHECK (
    ("target_amount" IS NULL OR "target_amount" > 0)
    AND ("ends_at" IS NULL OR "starts_at" IS NULL OR "ends_at" >= "starts_at")
  );

ALTER TABLE "opening_balances"
  ADD CONSTRAINT "chk_opening_balances_non_negative"
  CHECK ("amount" >= 0);

ALTER TABLE "members"
  ADD CONSTRAINT "chk_members_obligation_start"
  CHECK ("obligation_start_year" BETWEEN 2000 AND 2100 AND "obligation_start_month" BETWEEN 1 AND 12);

ALTER TABLE "contribution_obligations"
  ADD CONSTRAINT "chk_contribution_obligations_bounds"
  CHECK (
    "obligation_year" BETWEEN 2000 AND 2100
    AND "obligation_month" BETWEEN 1 AND 12
    AND "amount_due" > 0
    AND "amount_paid" >= 0
    AND "amount_paid" <= "amount_due"
  );

ALTER TABLE "contribution_payments"
  ADD CONSTRAINT "chk_contribution_payments_positive_amount"
  CHECK ("amount" > 0);

ALTER TABLE "contribution_payment_targets"
  ADD CONSTRAINT "chk_contribution_payment_targets_bounds"
  CHECK ("target_year" BETWEEN 2000 AND 2100 AND "target_month" BETWEEN 1 AND 12 AND "priority_order" > 0);

ALTER TABLE "contribution_allocations"
  ADD CONSTRAINT "chk_contribution_allocations_sign"
  CHECK (
    "amount" <> 0
    AND (
      ("reverses_allocation_id" IS NULL AND "amount" > 0)
      OR ("reverses_allocation_id" IS NOT NULL AND "amount" < 0 AND "replaces_allocation_id" IS NULL)
    )
  );

ALTER TABLE "contribution_credits"
  ADD CONSTRAINT "chk_contribution_credits_bounds"
  CHECK ("original_amount" > 0 AND "remaining_amount" >= 0 AND "remaining_amount" <= "original_amount");

ALTER TABLE "contribution_credit_targets"
  ADD CONSTRAINT "chk_contribution_credit_targets_bounds"
  CHECK ("target_year" BETWEEN 2000 AND 2100 AND "target_month" BETWEEN 1 AND 12 AND "priority_order" > 0);

ALTER TABLE "contribution_credit_allocations"
  ADD CONSTRAINT "chk_contribution_credit_allocations_sign"
  CHECK (
    "amount" <> 0
    AND (
      ("reverses_credit_allocation_id" IS NULL AND "amount" > 0)
      OR ("reverses_credit_allocation_id" IS NOT NULL AND "amount" < 0 AND "replaces_credit_allocation_id" IS NULL)
    )
  );

ALTER TABLE "donations"
  ADD CONSTRAINT "chk_donations_positive_amount"
  CHECK ("amount" > 0);

ALTER TABLE "payment_attempts"
  ADD CONSTRAINT "chk_payment_attempts_amount_and_xor"
  CHECK (
    "amount" > 0
    AND (
      ("source_type" = 'DONATION'::"PaymentSourceType" AND "donation_id" IS NOT NULL AND "contribution_payment_id" IS NULL)
      OR ("source_type" = 'CONTRIBUTION_PAYMENT'::"PaymentSourceType" AND "contribution_payment_id" IS NOT NULL AND "donation_id" IS NULL)
    )
  );

ALTER TABLE "refunds"
  ADD CONSTRAINT "chk_refunds_amount_and_pol05"
  CHECK (
    "amount" > 0
    AND length(btrim("committee_approval_ref")) > 0
  );

ALTER TABLE "receipts"
  ADD CONSTRAINT "chk_receipts_integrity"
  CHECK (
    "amount" > 0
    AND ("replaces_receipt_id" IS NULL OR "replaces_receipt_id" <> "id")
    AND (
      ("source_type" = 'DONATION'::"PaymentSourceType" AND "donation_id" IS NOT NULL AND "contribution_payment_id" IS NULL)
      OR ("source_type" = 'CONTRIBUTION_PAYMENT'::"PaymentSourceType" AND "contribution_payment_id" IS NOT NULL AND "donation_id" IS NULL)
    )
  );

ALTER TABLE "expenses"
  ADD CONSTRAINT "chk_expenses_amount_and_rules"
  CHECK (
    "amount" > 0
    -- POL-03A 2-source gateway-fee XOR
    AND (
      ("source_donation_id" IS NULL AND "source_contribution_payment_id" IS NULL)
      OR (
        "category" = 'GATEWAY_FEE'::"ExpenseCategory"
        AND (
          ("source_donation_id" IS NOT NULL AND "source_contribution_payment_id" IS NULL)
          OR ("source_contribution_payment_id" IS NOT NULL AND "source_donation_id" IS NULL)
        )
      )
    )
    -- BDT 5,000 threshold, beneficiary assistance & override approval (POL-03B GATEWAY_FEE deferred to M5; POL-05 mandatory evidence file)
    AND (
      "category" = 'GATEWAY_FEE'::"ExpenseCategory"
      OR (
        "amount" <= 5000.00
        AND "category" <> 'BENEFICIARY_ASSISTANCE'::"ExpenseCategory"
        AND "is_negative_balance_override" = false
        AND "requires_committee_approval" = false
      )
      OR (
        "requires_committee_approval" = true
        AND "committee_approval_ref" IS NOT NULL
        AND length(btrim("committee_approval_ref")) > 0
        AND "committee_approval_date" IS NOT NULL
        AND "approval_evidence_file_id" IS NOT NULL
      )
    )
    -- Negative-balance override reason required
    AND (
      "is_negative_balance_override" = false
      OR (
        "negative_override_reason" IS NOT NULL
        AND length(btrim("negative_override_reason")) > 0
        AND "requires_committee_approval" = true
      )
    )
  );

ALTER TABLE "fund_transfers"
  ADD CONSTRAINT "chk_fund_transfers_valid"
  CHECK ("amount" > 0 AND "source_fund_id" <> "destination_fund_id");

ALTER TABLE "ledger_adjustments"
  ADD CONSTRAINT "chk_ledger_adjustments_positive_amount"
  CHECK ("amount" > 0);

ALTER TABLE "ledger_transactions"
  ADD CONSTRAINT "chk_ledger_transactions_source_xor"
  CHECK (
    (
      ("contribution_payment_id" IS NOT NULL)::int
      + ("donation_id" IS NOT NULL)::int
      + ("refund_id" IS NOT NULL)::int
      + ("expense_id" IS NOT NULL)::int
      + ("fund_transfer_id" IS NOT NULL)::int
      + ("ledger_adjustment_id" IS NOT NULL)::int
    ) = 1
    AND (
      ("tx_type" = 'CONTRIBUTION'::"LedgerTransactionType" AND "contribution_payment_id" IS NOT NULL)
      OR ("tx_type" = 'DONATION'::"LedgerTransactionType" AND "donation_id" IS NOT NULL)
      OR ("tx_type" = 'REFUND'::"LedgerTransactionType" AND "refund_id" IS NOT NULL)
      OR ("tx_type" IN ('EXPENSE'::"LedgerTransactionType", 'ASSISTANCE'::"LedgerTransactionType") AND "expense_id" IS NOT NULL)
      OR ("tx_type" = 'TRANSFER'::"LedgerTransactionType" AND "fund_transfer_id" IS NOT NULL)
      OR ("tx_type" = 'ADJUSTMENT'::"LedgerTransactionType" AND "ledger_adjustment_id" IS NOT NULL)
    )
  );

ALTER TABLE "ledger_entries"
  ADD CONSTRAINT "chk_ledger_entries_positive_amount"
  CHECK ("amount" > 0);

ALTER TABLE "reconciliations"
  ADD CONSTRAINT "chk_reconciliations_bounds"
  CHECK ("period_end" >= "period_start" AND "difference_amount" = ("statement_balance" - "system_balance"));

ALTER TABLE "beneficiary_media"
  ADD CONSTRAINT "chk_beneficiary_media_publication"
  CHECK (
    "is_published" = false
    OR ("consent_recorded" = true AND "approved_by_user_id" IS NOT NULL AND "approved_at" IS NOT NULL)
  );

-- =============================================================================
-- 4. Immutability & Retention Triggers
-- =============================================================================

CREATE OR REPLACE FUNCTION "kwoms_forbid_mutation"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Table % is append-only/immutable (% not permitted)', TG_TABLE_NAME, TG_OP;
END;
$$;

CREATE OR REPLACE FUNCTION "kwoms_forbid_delete"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Physical deletion from % is prohibited; preserve financial/audit history', TG_TABLE_NAME;
END;
$$;

-- Strictly append-only tables (no UPDATE or DELETE)
CREATE TRIGGER "trg_audit_logs_immutable"
  BEFORE UPDATE OR DELETE ON "audit_logs"
  FOR EACH ROW EXECUTE FUNCTION "kwoms_forbid_mutation"();

CREATE TRIGGER "trg_ledger_transactions_immutable"
  BEFORE UPDATE OR DELETE ON "ledger_transactions"
  FOR EACH ROW EXECUTE FUNCTION "kwoms_forbid_mutation"();

CREATE TRIGGER "trg_ledger_entries_immutable"
  BEFORE UPDATE OR DELETE ON "ledger_entries"
  FOR EACH ROW EXECUTE FUNCTION "kwoms_forbid_mutation"();

CREATE TRIGGER "trg_contribution_allocations_immutable"
  BEFORE UPDATE OR DELETE ON "contribution_allocations"
  FOR EACH ROW EXECUTE FUNCTION "kwoms_forbid_mutation"();

CREATE TRIGGER "trg_contribution_credit_allocations_immutable"
  BEFORE UPDATE OR DELETE ON "contribution_credit_allocations"
  FOR EACH ROW EXECUTE FUNCTION "kwoms_forbid_mutation"();

-- Historical financial & receipt tables (no physical DELETE)
CREATE TRIGGER "trg_receipts_no_delete"
  BEFORE DELETE ON "receipts"
  FOR EACH ROW EXECUTE FUNCTION "kwoms_forbid_delete"();

CREATE TRIGGER "trg_donations_no_delete"
  BEFORE DELETE ON "donations"
  FOR EACH ROW EXECUTE FUNCTION "kwoms_forbid_delete"();

CREATE TRIGGER "trg_contribution_payments_no_delete"
  BEFORE DELETE ON "contribution_payments"
  FOR EACH ROW EXECUTE FUNCTION "kwoms_forbid_delete"();

CREATE TRIGGER "trg_refunds_no_delete"
  BEFORE DELETE ON "refunds"
  FOR EACH ROW EXECUTE FUNCTION "kwoms_forbid_delete"();

CREATE TRIGGER "trg_expenses_no_delete"
  BEFORE DELETE ON "expenses"
  FOR EACH ROW EXECUTE FUNCTION "kwoms_forbid_delete"();

CREATE TRIGGER "trg_fund_transfers_no_delete"
  BEFORE DELETE ON "fund_transfers"
  FOR EACH ROW EXECUTE FUNCTION "kwoms_forbid_delete"();

CREATE TRIGGER "trg_ledger_adjustments_no_delete"
  BEFORE DELETE ON "ledger_adjustments"
  FOR EACH ROW EXECUTE FUNCTION "kwoms_forbid_delete"();

CREATE TRIGGER "trg_opening_balances_no_delete"
  BEFORE DELETE ON "opening_balances"
  FOR EACH ROW EXECUTE FUNCTION "kwoms_forbid_delete"();

CREATE TRIGGER "trg_reconciliations_no_delete"
  BEFORE DELETE ON "reconciliations"
  FOR EACH ROW EXECUTE FUNCTION "kwoms_forbid_delete"();

CREATE TRIGGER "trg_assistance_records_no_delete"
  BEFORE DELETE ON "assistance_records"
  FOR EACH ROW EXECUTE FUNCTION "kwoms_forbid_delete"();

-- =============================================================================
-- 5. Cross-Table Business & Ledger Invariant Triggers
-- =============================================================================

-- POL-04: AssistanceRecord must point to a BENEFICIARY_ASSISTANCE Expense
CREATE OR REPLACE FUNCTION "kwoms_validate_assistance_expense_category"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_category "ExpenseCategory";
BEGIN
  SELECT "category" INTO v_category FROM "expenses" WHERE "id" = NEW."expense_id";
  IF v_category IS DISTINCT FROM 'BENEFICIARY_ASSISTANCE'::"ExpenseCategory" THEN
    RAISE EXCEPTION 'POL-04 violation: assistance_records.expense_id (%) must reference an Expense with category BENEFICIARY_ASSISTANCE', NEW."expense_id";
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "trg_assistance_records_category_check"
  BEFORE INSERT OR UPDATE OF "expense_id" ON "assistance_records"
  FOR EACH ROW EXECUTE FUNCTION "kwoms_validate_assistance_expense_category"();

-- POL-04 DEFERRABLE: Confirmed BENEFICIARY_ASSISTANCE expense must have an AssistanceRecord
CREATE OR REPLACE FUNCTION "kwoms_validate_confirmed_assistance_has_record"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW."category" = 'BENEFICIARY_ASSISTANCE'::"ExpenseCategory"
     AND NEW."status" = 'CONFIRMED'::"ExpenseStatus" THEN
    IF NOT EXISTS (SELECT 1 FROM "assistance_records" WHERE "expense_id" = NEW."id") THEN
      RAISE EXCEPTION 'POL-04 violation: confirmed BENEFICIARY_ASSISTANCE expense (%) requires a linked assistance_records row', NEW."id";
    END IF;
  END IF;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER "trg_expenses_assistance_record_required"
  AFTER INSERT OR UPDATE ON "expenses"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION "kwoms_validate_confirmed_assistance_has_record"();

-- POL-14A: Receipt replacement parent consistency (same source, verified parent, replaced receipt SUPERSEDED)
CREATE OR REPLACE FUNCTION "kwoms_validate_receipt"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_parent "receipts"%ROWTYPE;
  v_source_status "PaymentVerificationStatus";
BEGIN
  IF NEW."source_type" = 'DONATION'::"PaymentSourceType" THEN
    SELECT "status" INTO v_source_status FROM "donations" WHERE "id" = NEW."donation_id";
    IF v_source_status IS DISTINCT FROM 'VERIFIED'::"PaymentVerificationStatus" THEN
      RAISE EXCEPTION 'Cannot issue receipt for unverified donation %', NEW."donation_id";
    END IF;
  ELSE
    SELECT "status" INTO v_source_status FROM "contribution_payments" WHERE "id" = NEW."contribution_payment_id";
    IF v_source_status IS DISTINCT FROM 'VERIFIED'::"PaymentVerificationStatus" THEN
      RAISE EXCEPTION 'Cannot issue receipt for unverified contribution payment %', NEW."contribution_payment_id";
    END IF;
  END IF;

  IF NEW."replaces_receipt_id" IS NOT NULL THEN
    SELECT * INTO v_parent FROM "receipts" WHERE "id" = NEW."replaces_receipt_id";
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Replaced receipt % not found', NEW."replaces_receipt_id";
    END IF;
    IF v_parent."source_type" <> NEW."source_type"
       OR v_parent."donation_id" IS DISTINCT FROM NEW."donation_id"
       OR v_parent."contribution_payment_id" IS DISTINCT FROM NEW."contribution_payment_id" THEN
      RAISE EXCEPTION 'POL-14A violation: cross-source receipt replacement is prohibited';
    END IF;
    IF v_parent."status" <> 'SUPERSEDED'::"ReceiptStatus" THEN
      RAISE EXCEPTION 'POL-14A violation: replaced receipt % must have status SUPERSEDED', NEW."replaces_receipt_id";
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER "trg_receipts_validate"
  BEFORE INSERT ON "receipts"
  FOR EACH ROW EXECUTE FUNCTION "kwoms_validate_receipt"();

-- Zakat & campaign/fund consistency on donations, expenses, fund_transfers, ledger_adjustments, ledger_entries
CREATE OR REPLACE FUNCTION "kwoms_validate_donation_fund_campaign"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_fund_zakat boolean;
  v_campaign_fund uuid;
  v_campaign_status "CampaignStatus";
BEGIN
  SELECT "is_zakat" INTO v_fund_zakat FROM "funds" WHERE "id" = NEW."fund_id";
  IF NEW."campaign_id" IS NOT NULL THEN
    SELECT "fund_id", "status" INTO v_campaign_fund, v_campaign_status
    FROM "campaigns" WHERE "id" = NEW."campaign_id";
    IF v_campaign_fund IS DISTINCT FROM NEW."fund_id" THEN
      RAISE EXCEPTION 'Campaign donation fund_id must match campaign.fund_id';
    END IF;
    IF TG_OP = 'INSERT' AND v_campaign_status <> 'ACTIVE'::"CampaignStatus" THEN
      RAISE EXCEPTION 'Donations are accepted only while campaign % is ACTIVE', NEW."campaign_id";
    END IF;
  END IF;
  IF NEW."is_zakat" = true AND v_fund_zakat IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Zakat donations must target Zakat Fund or a Zakat-linked campaign';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "trg_donations_fund_campaign"
  BEFORE INSERT OR UPDATE ON "donations"
  FOR EACH ROW EXECUTE FUNCTION "kwoms_validate_donation_fund_campaign"();

CREATE OR REPLACE FUNCTION "kwoms_validate_expense_campaign_fund"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_campaign_fund uuid;
BEGIN
  IF NEW."campaign_id" IS NOT NULL THEN
    SELECT "fund_id" INTO v_campaign_fund FROM "campaigns" WHERE "id" = NEW."campaign_id";
    IF v_campaign_fund IS DISTINCT FROM NEW."fund_id" THEN
      RAISE EXCEPTION 'Campaign-linked expense fund_id must match campaign.fund_id';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "trg_expenses_campaign_fund"
  BEFORE INSERT OR UPDATE ON "expenses"
  FOR EACH ROW EXECUTE FUNCTION "kwoms_validate_expense_campaign_fund"();

CREATE OR REPLACE FUNCTION "kwoms_validate_transfer_non_zakat"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_src_zakat boolean;
  v_dst_zakat boolean;
BEGIN
  SELECT "is_zakat" INTO v_src_zakat FROM "funds" WHERE "id" = NEW."source_fund_id";
  SELECT "is_zakat" INTO v_dst_zakat FROM "funds" WHERE "id" = NEW."destination_fund_id";
  IF v_src_zakat = true OR v_dst_zakat = true THEN
    RAISE EXCEPTION 'Zakat funds cannot participate in fund transfers (BR-44)';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "trg_fund_transfers_non_zakat"
  BEFORE INSERT OR UPDATE ON "fund_transfers"
  FOR EACH ROW EXECUTE FUNCTION "kwoms_validate_transfer_non_zakat"();

CREATE OR REPLACE FUNCTION "kwoms_validate_campaign_fund_match"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_campaign_fund uuid;
BEGIN
  IF NEW."campaign_id" IS NOT NULL THEN
    SELECT "fund_id" INTO v_campaign_fund FROM "campaigns" WHERE "id" = NEW."campaign_id";
    IF v_campaign_fund IS DISTINCT FROM NEW."fund_id" THEN
      RAISE EXCEPTION 'Campaign-linked % row must use the campaign permanent fund', TG_TABLE_NAME;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "trg_ledger_adjustments_campaign_fund"
  BEFORE INSERT OR UPDATE ON "ledger_adjustments"
  FOR EACH ROW EXECUTE FUNCTION "kwoms_validate_campaign_fund_match"();

CREATE TRIGGER "trg_ledger_entries_campaign_fund"
  BEFORE INSERT ON "ledger_entries"
  FOR EACH ROW EXECUTE FUNCTION "kwoms_validate_campaign_fund_match"();

-- LedgerTransaction source verification & POL-04 EXPENSE vs ASSISTANCE consistency
CREATE OR REPLACE FUNCTION "kwoms_validate_ledger_transaction_source"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_payment_status "PaymentVerificationStatus";
  v_refund_status "RefundStatus";
  v_expense_status "ExpenseStatus";
  v_expense_cat "ExpenseCategory";
BEGIN
  IF NEW."contribution_payment_id" IS NOT NULL THEN
    SELECT "status" INTO v_payment_status FROM "contribution_payments" WHERE "id" = NEW."contribution_payment_id";
    IF v_payment_status IS DISTINCT FROM 'VERIFIED'::"PaymentVerificationStatus" THEN
      RAISE EXCEPTION 'Cannot post ledger transaction for unverified contribution payment %', NEW."contribution_payment_id";
    END IF;
  ELSIF NEW."donation_id" IS NOT NULL THEN
    SELECT "status" INTO v_payment_status FROM "donations" WHERE "id" = NEW."donation_id";
    IF v_payment_status IS DISTINCT FROM 'VERIFIED'::"PaymentVerificationStatus" THEN
      RAISE EXCEPTION 'Cannot post ledger transaction for unverified donation %', NEW."donation_id";
    END IF;
  ELSIF NEW."refund_id" IS NOT NULL THEN
    SELECT "status" INTO v_refund_status FROM "refunds" WHERE "id" = NEW."refund_id";
    IF v_refund_status IS DISTINCT FROM 'SUCCESSFUL'::"RefundStatus" THEN
      RAISE EXCEPTION 'Cannot post ledger transaction for non-successful refund %', NEW."refund_id";
    END IF;
  ELSIF NEW."expense_id" IS NOT NULL THEN
    SELECT "status", "category" INTO v_expense_status, v_expense_cat FROM "expenses" WHERE "id" = NEW."expense_id";
    IF v_expense_status IS DISTINCT FROM 'CONFIRMED'::"ExpenseStatus" THEN
      RAISE EXCEPTION 'Cannot post ledger transaction for unconfirmed expense %', NEW."expense_id";
    END IF;
    IF v_expense_cat = 'BENEFICIARY_ASSISTANCE'::"ExpenseCategory"
       AND NEW."tx_type" <> 'ASSISTANCE'::"LedgerTransactionType" THEN
      RAISE EXCEPTION 'POL-04 violation: BENEFICIARY_ASSISTANCE expense must post tx_type ASSISTANCE';
    END IF;
    IF v_expense_cat <> 'BENEFICIARY_ASSISTANCE'::"ExpenseCategory"
       AND NEW."tx_type" <> 'EXPENSE'::"LedgerTransactionType" THEN
      RAISE EXCEPTION 'Non-assistance expense must post tx_type EXPENSE';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "trg_ledger_transactions_source_check"
  BEFORE INSERT ON "ledger_transactions"
  FOR EACH ROW EXECUTE FUNCTION "kwoms_validate_ledger_transaction_source"();

-- DEFERRABLE LedgerTransaction entry count & transfer balance checks
CREATE OR REPLACE FUNCTION "kwoms_validate_ledger_tx_entries"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_entry_count int;
  v_debit_sum numeric(14,2);
  v_credit_sum numeric(14,2);
  v_transfer_amt numeric(14,2);
BEGIN
  SELECT COUNT(*),
         COALESCE(SUM(CASE WHEN "direction" = 'DEBIT'::"LedgerEntryDirection" THEN "amount" ELSE 0 END), 0),
         COALESCE(SUM(CASE WHEN "direction" = 'CREDIT'::"LedgerEntryDirection" THEN "amount" ELSE 0 END), 0)
  INTO v_entry_count, v_debit_sum, v_credit_sum
  FROM "ledger_entries"
  WHERE "transaction_id" = NEW."id";

  IF v_entry_count < 1 THEN
    RAISE EXCEPTION 'LedgerTransaction % must have at least one LedgerEntry', NEW."id";
  END IF;

  IF NEW."tx_type" = 'TRANSFER'::"LedgerTransactionType" THEN
    SELECT "amount" INTO v_transfer_amt FROM "fund_transfers" WHERE "id" = NEW."fund_transfer_id";
    IF v_debit_sum <> v_credit_sum OR v_debit_sum <> v_transfer_amt THEN
      RAISE EXCEPTION 'Transfer LedgerTransaction % debits (%) and credits (%) must equal transfer amount (%)', NEW."id", v_debit_sum, v_credit_sum, v_transfer_amt;
    END IF;
  END IF;

  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER "trg_ledger_transactions_entries_check"
  AFTER INSERT ON "ledger_transactions"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION "kwoms_validate_ledger_tx_entries"();

-- Non-negative fund balance guard on DEBIT ledger entries (unless approved negative-balance override expense)
CREATE OR REPLACE FUNCTION "kwoms_enforce_fund_balance_on_debit"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_tx "ledger_transactions"%ROWTYPE;
  v_override boolean := false;
  v_opening numeric(14,2) := 0;
  v_credits numeric(14,2) := 0;
  v_debits numeric(14,2) := 0;
BEGIN
  IF NEW."direction" <> 'DEBIT'::"LedgerEntryDirection" THEN
    RETURN NULL;
  END IF;

  -- Lock fund row to serialize concurrent balance-decreasing postings
  PERFORM 1 FROM "funds" WHERE "id" = NEW."fund_id" FOR UPDATE;

  SELECT * INTO v_tx FROM "ledger_transactions" WHERE "id" = NEW."transaction_id";
  IF v_tx."expense_id" IS NOT NULL THEN
    SELECT "is_negative_balance_override" INTO v_override FROM "expenses" WHERE "id" = v_tx."expense_id";
  END IF;

  IF v_override = true THEN
    RETURN NULL;
  END IF;

  SELECT COALESCE("amount", 0) INTO v_opening FROM "opening_balances" WHERE "fund_id" = NEW."fund_id";
  SELECT COALESCE(SUM(CASE WHEN "direction" = 'CREDIT'::"LedgerEntryDirection" THEN "amount" ELSE 0 END), 0),
         COALESCE(SUM(CASE WHEN "direction" = 'DEBIT'::"LedgerEntryDirection" THEN "amount" ELSE 0 END), 0)
  INTO v_credits, v_debits
  FROM "ledger_entries"
  WHERE "fund_id" = NEW."fund_id";

  IF (v_opening + v_credits - v_debits) < 0 THEN
    RAISE EXCEPTION 'Insufficient balance on fund % (balance = %)', NEW."fund_id", (v_opening + v_credits - v_debits);
  END IF;

  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER "trg_ledger_entries_balance_guard"
  AFTER INSERT ON "ledger_entries"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION "kwoms_enforce_fund_balance_on_debit"();

-- Refund cumulative cap check (FR-08-05, BR-42)
CREATE OR REPLACE FUNCTION "kwoms_validate_refund_cap"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_donation_amount numeric(14,2);
  v_donation_status "PaymentVerificationStatus";
  v_refunded numeric(14,2);
BEGIN
  SELECT "amount", "status" INTO v_donation_amount, v_donation_status
  FROM "donations"
  WHERE "id" = NEW."donation_id"
  FOR UPDATE;

  IF v_donation_status IS DISTINCT FROM 'VERIFIED'::"PaymentVerificationStatus" THEN
    RAISE EXCEPTION 'Refund requires a VERIFIED donation (%)', NEW."donation_id";
  END IF;

  IF NEW."status" = 'SUCCESSFUL'::"RefundStatus" THEN
    SELECT COALESCE(SUM("amount"), 0) INTO v_refunded
    FROM "refunds"
    WHERE "donation_id" = NEW."donation_id"
      AND "status" = 'SUCCESSFUL'::"RefundStatus"
      AND "id" <> NEW."id";

    IF (v_refunded + NEW."amount") > v_donation_amount THEN
      RAISE EXCEPTION 'Cumulative successful refunds (% + %) exceed donation amount (%)', v_refunded, NEW."amount", v_donation_amount;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER "trg_refunds_cap_check"
  BEFORE INSERT OR UPDATE ON "refunds"
  FOR EACH ROW EXECUTE FUNCTION "kwoms_validate_refund_cap"();

-- =============================================================================
-- 6. Contribution Allocation, Credit Cap & Full-Reversal-Only Enforcement
-- =============================================================================

CREATE OR REPLACE FUNCTION "kwoms_validate_payment_allocation_insert"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_pay_status "PaymentVerificationStatus";
  v_orig "contribution_allocations"%ROWTYPE;
BEGIN
  SELECT "status" INTO v_pay_status
  FROM "contribution_payments"
  WHERE "id" = NEW."contribution_payment_id"
  FOR UPDATE;

  IF v_pay_status IS DISTINCT FROM 'VERIFIED'::"PaymentVerificationStatus" THEN
    RAISE EXCEPTION 'Cannot allocate unverified contribution payment %', NEW."contribution_payment_id";
  END IF;

  IF NEW."reverses_allocation_id" IS NOT NULL THEN
    SELECT * INTO v_orig
    FROM "contribution_allocations"
    WHERE "id" = NEW."reverses_allocation_id"
    FOR UPDATE;

    IF v_orig."reverses_allocation_id" IS NOT NULL THEN
      RAISE EXCEPTION 'Cannot reverse a reversal allocation row (%)', NEW."reverses_allocation_id";
    END IF;
    IF NEW."amount" <> -v_orig."amount" THEN
      RAISE EXCEPTION 'Full-reversal-only violation: reversal amount (%) must equal -%', NEW."amount", v_orig."amount";
    END IF;
  END IF;

  IF NEW."replaces_allocation_id" IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM "contribution_allocations"
      WHERE "reverses_allocation_id" = NEW."replaces_allocation_id"
    ) THEN
      RAISE EXCEPTION 'Replacement allocation requires original allocation (%) to be reversed first', NEW."replaces_allocation_id";
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER "trg_contribution_allocations_before_insert"
  BEFORE INSERT ON "contribution_allocations"
  FOR EACH ROW EXECUTE FUNCTION "kwoms_validate_payment_allocation_insert"();

CREATE OR REPLACE FUNCTION "kwoms_validate_payment_allocation_caps"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_pay_amount numeric(14,2);
  v_pay_alloc_sum numeric(14,2);
  v_obl_due numeric(14,2);
  v_obl_alloc_sum numeric(14,2);
  v_active_pair_count int;
BEGIN
  SELECT "amount" INTO v_pay_amount
  FROM "contribution_payments" WHERE "id" = NEW."contribution_payment_id" FOR UPDATE;

  SELECT COALESCE(SUM("amount"), 0) INTO v_pay_alloc_sum
  FROM "contribution_allocations" WHERE "contribution_payment_id" = NEW."contribution_payment_id";

  IF v_pay_alloc_sum < 0 OR v_pay_alloc_sum > v_pay_amount THEN
    RAISE EXCEPTION 'Net payment allocations (%) out of bounds [0, %] for payment %', v_pay_alloc_sum, v_pay_amount, NEW."contribution_payment_id";
  END IF;

  SELECT "amount_due" INTO v_obl_due
  FROM "contribution_obligations" WHERE "id" = NEW."obligation_id" FOR UPDATE;

  SELECT
    COALESCE((SELECT SUM("amount") FROM "contribution_allocations" WHERE "obligation_id" = NEW."obligation_id"), 0)
    + COALESCE((SELECT SUM("amount") FROM "contribution_credit_allocations" WHERE "obligation_id" = NEW."obligation_id"), 0)
  INTO v_obl_alloc_sum;

  IF v_obl_alloc_sum < 0 OR v_obl_alloc_sum > v_obl_due THEN
    RAISE EXCEPTION 'Net obligation allocations (%) out of bounds [0, %] for obligation %', v_obl_alloc_sum, v_obl_due, NEW."obligation_id";
  END IF;

  SELECT COUNT(*) INTO v_active_pair_count
  FROM "contribution_allocations" a
  WHERE a."contribution_payment_id" = NEW."contribution_payment_id"
    AND a."obligation_id" = NEW."obligation_id"
    AND a."reverses_allocation_id" IS NULL
    AND NOT EXISTS (
      SELECT 1 FROM "contribution_allocations" r WHERE r."reverses_allocation_id" = a."id"
    );

  IF v_active_pair_count > 1 THEN
    RAISE EXCEPTION 'Duplicate active allocation for payment % and obligation %', NEW."contribution_payment_id", NEW."obligation_id";
  END IF;

  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER "trg_contribution_allocations_caps"
  AFTER INSERT ON "contribution_allocations"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION "kwoms_validate_payment_allocation_caps"();

CREATE OR REPLACE FUNCTION "kwoms_validate_credit_allocation_insert"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_orig "contribution_credit_allocations"%ROWTYPE;
BEGIN
  IF NEW."reverses_credit_allocation_id" IS NOT NULL THEN
    SELECT * INTO v_orig
    FROM "contribution_credit_allocations"
    WHERE "id" = NEW."reverses_credit_allocation_id"
    FOR UPDATE;

    IF v_orig."reverses_credit_allocation_id" IS NOT NULL THEN
      RAISE EXCEPTION 'Cannot reverse a credit reversal allocation row (%)', NEW."reverses_credit_allocation_id";
    END IF;
    IF NEW."amount" <> -v_orig."amount" THEN
      RAISE EXCEPTION 'Full-reversal-only violation: credit reversal amount (%) must equal -%', NEW."amount", v_orig."amount";
    END IF;
  END IF;

  IF NEW."replaces_credit_allocation_id" IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM "contribution_credit_allocations"
      WHERE "reverses_credit_allocation_id" = NEW."replaces_credit_allocation_id"
    ) THEN
      RAISE EXCEPTION 'Replacement credit allocation requires original allocation (%) to be reversed first', NEW."replaces_credit_allocation_id";
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER "trg_contribution_credit_allocations_before_insert"
  BEFORE INSERT ON "contribution_credit_allocations"
  FOR EACH ROW EXECUTE FUNCTION "kwoms_validate_credit_allocation_insert"();

CREATE OR REPLACE FUNCTION "kwoms_validate_credit_allocation_caps"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_credit_orig numeric(14,2);
  v_credit_alloc_sum numeric(14,2);
  v_obl_due numeric(14,2);
  v_obl_alloc_sum numeric(14,2);
  v_active_pair_count int;
BEGIN
  SELECT "original_amount" INTO v_credit_orig
  FROM "contribution_credits" WHERE "id" = NEW."credit_id" FOR UPDATE;

  SELECT COALESCE(SUM("amount"), 0) INTO v_credit_alloc_sum
  FROM "contribution_credit_allocations" WHERE "credit_id" = NEW."credit_id";

  IF v_credit_alloc_sum < 0 OR v_credit_alloc_sum > v_credit_orig THEN
    RAISE EXCEPTION 'Net credit allocations (%) out of bounds [0, %] for credit %', v_credit_alloc_sum, v_credit_orig, NEW."credit_id";
  END IF;

  SELECT "amount_due" INTO v_obl_due
  FROM "contribution_obligations" WHERE "id" = NEW."obligation_id" FOR UPDATE;

  SELECT
    COALESCE((SELECT SUM("amount") FROM "contribution_allocations" WHERE "obligation_id" = NEW."obligation_id"), 0)
    + COALESCE((SELECT SUM("amount") FROM "contribution_credit_allocations" WHERE "obligation_id" = NEW."obligation_id"), 0)
  INTO v_obl_alloc_sum;

  IF v_obl_alloc_sum < 0 OR v_obl_alloc_sum > v_obl_due THEN
    RAISE EXCEPTION 'Net obligation allocations (%) out of bounds [0, %] for obligation %', v_obl_alloc_sum, v_obl_due, NEW."obligation_id";
  END IF;

  SELECT COUNT(*) INTO v_active_pair_count
  FROM "contribution_credit_allocations" a
  WHERE a."credit_id" = NEW."credit_id"
    AND a."obligation_id" = NEW."obligation_id"
    AND a."reverses_credit_allocation_id" IS NULL
    AND NOT EXISTS (
      SELECT 1 FROM "contribution_credit_allocations" r WHERE r."reverses_credit_allocation_id" = a."id"
    );

  IF v_active_pair_count > 1 THEN
    RAISE EXCEPTION 'Duplicate active credit allocation for credit % and obligation %', NEW."credit_id", NEW."obligation_id";
  END IF;

  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER "trg_contribution_credit_allocations_caps"
  AFTER INSERT ON "contribution_credit_allocations"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION "kwoms_validate_credit_allocation_caps"();

-- Full-reversal-only payment-level LedgerAdjustment enforcement
CREATE OR REPLACE FUNCTION "kwoms_validate_contribution_payment_reversal"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_pay "contribution_payments"%ROWTYPE;
  v_tx_id uuid;
  v_unreversed_allocs int;
  v_unreversed_credit boolean;
BEGIN
  IF NEW."reverses_contribution_payment_id" IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_pay
  FROM "contribution_payments"
  WHERE "id" = NEW."reverses_contribution_payment_id"
  FOR UPDATE;

  SELECT "id" INTO v_tx_id
  FROM "ledger_transactions"
  WHERE "contribution_payment_id" = v_pay."id";

  IF NEW."direction" <> 'DEBIT'::"LedgerEntryDirection"
     OR NEW."amount" <> v_pay."amount"
     OR NEW."reverses_transaction_id" IS DISTINCT FROM v_tx_id THEN
    RAISE EXCEPTION 'Full-reversal-only violation on LedgerAdjustment % for contribution payment %', NEW."id", v_pay."id";
  END IF;

  IF v_pay."is_reversed" IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Contribution payment % must be marked is_reversed = true when reversed', v_pay."id";
  END IF;

  SELECT COUNT(*) INTO v_unreversed_allocs
  FROM "contribution_allocations" a
  WHERE a."contribution_payment_id" = v_pay."id"
    AND a."reverses_allocation_id" IS NULL
    AND NOT EXISTS (
      SELECT 1 FROM "contribution_allocations" r WHERE r."reverses_allocation_id" = a."id"
    );

  IF v_unreversed_allocs > 0 THEN
    RAISE EXCEPTION 'All payment allocations for reversed contribution payment % must be reversed in the same transaction', v_pay."id";
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM "contribution_credits" c
    WHERE c."source_payment_id" = v_pay."id"
      AND (c."is_reversed" = false OR c."remaining_amount" <> 0)
  ) INTO v_unreversed_credit;

  IF v_unreversed_credit THEN
    RAISE EXCEPTION 'ContributionCredit for reversed payment % must be fully unwound and marked is_reversed = true', v_pay."id";
  END IF;

  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER "trg_ledger_adjustments_payment_reversal"
  AFTER INSERT ON "ledger_adjustments"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION "kwoms_validate_contribution_payment_reversal"();

-- NotificationDelivery consistency with parent Notification
CREATE OR REPLACE FUNCTION "kwoms_validate_notification_delivery"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_notif "notifications"%ROWTYPE;
BEGIN
  SELECT * INTO v_notif FROM "notifications" WHERE "id" = NEW."notification_id";
  IF (v_notif."member_id" IS NOT NULL AND NEW."member_id" IS DISTINCT FROM v_notif."member_id")
     OR (v_notif."obligation_id" IS NOT NULL AND NEW."obligation_id" IS DISTINCT FROM v_notif."obligation_id")
     OR (v_notif."reminder_cycle" IS NOT NULL AND NEW."reminder_cycle" IS DISTINCT FROM v_notif."reminder_cycle") THEN
    RAISE EXCEPTION 'NotificationDelivery % fields must match parent Notification %', NEW."id", NEW."notification_id";
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "trg_notification_deliveries_parent_match"
  BEFORE INSERT OR UPDATE ON "notification_deliveries"
  FOR EACH ROW EXECUTE FUNCTION "kwoms_validate_notification_delivery"();
