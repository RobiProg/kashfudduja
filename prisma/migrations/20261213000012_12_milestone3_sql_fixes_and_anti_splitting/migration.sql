-- KWOMS Milestone 3 Migration 12: C-01, C-04, POL-06 Anti-Splitting & AUD-01 Guards
-- Patches recorded Milestone 1 SQL defects and adds PostgreSQL enforcement for approved
-- 2026-12-13 Milestone 3 policies (`POL-03B`, `POL-06`, `AUD-01`).

-- =============================================================================
-- 1. C-01 Patch: GATEWAY_FEE negative-balance override cannot bypass committee approval/POL-05
-- =============================================================================

ALTER TABLE "expenses"
  DROP CONSTRAINT "chk_expenses_amount_and_rules";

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
    -- POL-03B: contractual GATEWAY_FEE exempt from >5,000 pre-approval ONLY when not a negative-balance override;
    -- POL-05: all committee-approved expenses (incl. BENEFICIARY_ASSISTANCE and all negative overrides) require ref, date, and evidence file.
    AND (
      (
        "category" = 'GATEWAY_FEE'::"ExpenseCategory"
        AND "is_negative_balance_override" = false
      )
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
    -- Negative-balance override always requires reason + full committee approval
    AND (
      "is_negative_balance_override" = false
      OR (
        "negative_override_reason" IS NOT NULL
        AND length(btrim("negative_override_reason")) > 0
        AND "requires_committee_approval" = true
        AND "committee_approval_ref" IS NOT NULL
        AND length(btrim("committee_approval_ref")) > 0
        AND "committee_approval_date" IS NOT NULL
        AND "approval_evidence_file_id" IS NOT NULL
      )
    )
  );

-- =============================================================================
-- 2. C-04 Patch: Block non-Zakat donations targeting a Zakat fund or Zakat campaign
-- =============================================================================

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
  IF NEW."is_zakat" = false AND v_fund_zakat = true THEN
    RAISE EXCEPTION 'Non-Zakat donations cannot target Zakat Fund or a Zakat-linked campaign (C-04)';
  END IF;
  RETURN NEW;
END;
$$;

-- =============================================================================
-- 3. POL-06 Approved (2026-12-13): 7-Day Asia/Dhaka Fund-Level Anti-Splitting Trigger
-- =============================================================================

CREATE INDEX "idx_expenses_pol06_window"
  ON "expenses" ("fund_id", "expense_date", "status", "category", "requires_committee_approval");

CREATE OR REPLACE FUNCTION "kwoms_enforce_expense_anti_splitting"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_offset int;
  v_window_start date;
  v_window_end date;
  v_window_sum numeric(14,2);
  v_first_fund uuid;
  v_second_fund uuid;
BEGIN
  -- Only non-committee-approved OPERATIONAL/OTHER expenses in PENDING or CONFIRMED participate.
  IF NEW."status" = 'CANCELLED'::"ExpenseStatus"
     OR NEW."requires_committee_approval" = true
     OR NEW."category" NOT IN ('OPERATIONAL'::"ExpenseCategory", 'OTHER'::"ExpenseCategory") THEN
    RETURN NEW;
  END IF;

  -- Lock parent fund row(s) in deterministic UUID order to prevent concurrent split races & deadlocks.
  IF TG_OP = 'UPDATE' AND OLD."fund_id" IS DISTINCT FROM NEW."fund_id" THEN
    IF OLD."fund_id"::text < NEW."fund_id"::text THEN
      v_first_fund := OLD."fund_id";
      v_second_fund := NEW."fund_id";
    ELSE
      v_first_fund := NEW."fund_id";
      v_second_fund := OLD."fund_id";
    END IF;
    PERFORM 1 FROM "funds" WHERE "id" = v_first_fund FOR UPDATE;
    PERFORM 1 FROM "funds" WHERE "id" = v_second_fund FOR UPDATE;
  ELSE
    PERFORM 1 FROM "funds" WHERE "id" = NEW."fund_id" FOR UPDATE;
  END IF;

  -- Evaluate every 7-day calendar window [w .. w + 6 days] containing NEW.expense_date (blocks backdating bypasses).
  FOR v_offset IN 0..6 LOOP
    v_window_start := NEW."expense_date" - v_offset;
    v_window_end := v_window_start + 6;

    SELECT COALESCE(SUM(e."amount"), 0)
      INTO v_window_sum
    FROM "expenses" e
    WHERE e."fund_id" = NEW."fund_id"
      AND e."id" <> NEW."id"
      AND e."status" IN ('PENDING'::"ExpenseStatus", 'CONFIRMED'::"ExpenseStatus")
      AND e."category" IN ('OPERATIONAL'::"ExpenseCategory", 'OTHER'::"ExpenseCategory")
      AND e."requires_committee_approval" = false
      AND e."expense_date" BETWEEN v_window_start AND v_window_end
      AND NOT EXISTS (
        SELECT 1
        FROM "ledger_transactions" lt
        JOIN "ledger_adjustments" la ON la."reverses_transaction_id" = lt."id"
        WHERE lt."expense_id" = e."id"
      );

    IF (v_window_sum + NEW."amount") > 5000.00 THEN
      RAISE EXCEPTION 'POL-06 anti-splitting violation: 7-day non-committee fund total (% + % = %) for window %..% exceeds BDT 5000.00; committee approval required',
        v_window_sum, NEW."amount", (v_window_sum + NEW."amount"), v_window_start, v_window_end;
    END IF;
  END LOOP;

  RETURN NEW;
END;
$$;

CREATE TRIGGER "trg_expenses_pol06_anti_splitting"
  BEFORE INSERT OR UPDATE ON "expenses"
  FOR EACH ROW EXECUTE FUNCTION "kwoms_enforce_expense_anti_splitting"();

-- =============================================================================
-- 4. AUD-01 Support Guards: Non-empty adjustment reason & opening note hygiene
-- =============================================================================

ALTER TABLE "ledger_adjustments"
  ADD CONSTRAINT "chk_ledger_adjustments_reason_non_empty"
  CHECK (length(btrim("reason")) > 0);
