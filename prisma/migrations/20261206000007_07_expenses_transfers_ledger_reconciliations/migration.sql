-- KWOMS Milestone 1 Migration 07: Expenses, Fund Transfers, Ledger Adjustments, Ledger Transactions/Entries, and Reconciliations

-- CreateTable
CREATE TABLE "expenses" (
    "id" UUID NOT NULL,
    "fund_id" UUID NOT NULL,
    "campaign_id" UUID,
    "category" "ExpenseCategory" NOT NULL,
    "description" TEXT NOT NULL,
    "expense_date" DATE NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "status" "ExpenseStatus" NOT NULL DEFAULT 'PENDING',
    "requires_committee_approval" BOOLEAN NOT NULL DEFAULT false,
    "committee_approval_ref" TEXT,
    "committee_approval_date" DATE,
    "approval_evidence_file_id" UUID,
    "proof_file_id" UUID,
    "is_negative_balance_override" BOOLEAN NOT NULL DEFAULT false,
    "negative_override_reason" TEXT,
    "source_donation_id" UUID,
    "source_contribution_payment_id" UUID,
    "recorded_by_user_id" UUID NOT NULL,
    "confirmed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "expenses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fund_transfers" (
    "id" UUID NOT NULL,
    "source_fund_id" UUID NOT NULL,
    "destination_fund_id" UUID NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "reason" TEXT NOT NULL,
    "transfer_date" DATE NOT NULL,
    "recorded_by_user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fund_transfers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ledger_adjustments" (
    "id" UUID NOT NULL,
    "fund_id" UUID NOT NULL,
    "campaign_id" UUID,
    "direction" "LedgerEntryDirection" NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "reason" TEXT NOT NULL,
    "adjustment_date" DATE NOT NULL,
    "reverses_transaction_id" UUID,
    "reverses_contribution_payment_id" UUID,
    "evidence_file_id" UUID,
    "recorded_by_user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ledger_adjustments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ledger_transactions" (
    "id" UUID NOT NULL,
    "tx_type" "LedgerTransactionType" NOT NULL,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "description" TEXT,
    "contribution_payment_id" UUID,
    "donation_id" UUID,
    "refund_id" UUID,
    "expense_id" UUID,
    "fund_transfer_id" UUID,
    "ledger_adjustment_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ledger_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ledger_entries" (
    "id" UUID NOT NULL,
    "transaction_id" UUID NOT NULL,
    "fund_id" UUID NOT NULL,
    "campaign_id" UUID,
    "direction" "LedgerEntryDirection" NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ledger_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reconciliations" (
    "id" UUID NOT NULL,
    "period_start" DATE NOT NULL,
    "period_end" DATE NOT NULL,
    "account_channel" TEXT NOT NULL,
    "fund_id" UUID,
    "statement_balance" DECIMAL(14,2) NOT NULL,
    "system_balance" DECIMAL(14,2) NOT NULL,
    "difference_amount" DECIMAL(14,2) NOT NULL,
    "status" "ReconciliationStatus" NOT NULL,
    "notes" TEXT,
    "evidence_file_id" UUID,
    "recorded_by_user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reconciliations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "expenses_fund_id_status_idx" ON "expenses"("fund_id", "status");

-- CreateIndex
CREATE INDEX "expenses_campaign_id_status_idx" ON "expenses"("campaign_id", "status");

-- CreateIndex
CREATE INDEX "expenses_category_status_idx" ON "expenses"("category", "status");

-- CreateIndex
CREATE INDEX "expenses_source_donation_id_idx" ON "expenses"("source_donation_id");

-- CreateIndex
CREATE INDEX "expenses_source_contribution_payment_id_idx" ON "expenses"("source_contribution_payment_id");

-- CreateIndex
CREATE INDEX "fund_transfers_source_fund_id_created_at_idx" ON "fund_transfers"("source_fund_id", "created_at");

-- CreateIndex
CREATE INDEX "fund_transfers_destination_fund_id_created_at_idx" ON "fund_transfers"("destination_fund_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "ledger_adjustments_reverses_contribution_payment_id_key" ON "ledger_adjustments"("reverses_contribution_payment_id");

-- CreateIndex
CREATE INDEX "ledger_adjustments_fund_id_created_at_idx" ON "ledger_adjustments"("fund_id", "created_at");

-- CreateIndex
CREATE INDEX "ledger_adjustments_reverses_transaction_id_idx" ON "ledger_adjustments"("reverses_transaction_id");

-- CreateIndex
CREATE UNIQUE INDEX "ledger_transactions_contribution_payment_id_key" ON "ledger_transactions"("contribution_payment_id");

-- CreateIndex
CREATE UNIQUE INDEX "ledger_transactions_donation_id_key" ON "ledger_transactions"("donation_id");

-- CreateIndex
CREATE UNIQUE INDEX "ledger_transactions_refund_id_key" ON "ledger_transactions"("refund_id");

-- CreateIndex
CREATE UNIQUE INDEX "ledger_transactions_expense_id_key" ON "ledger_transactions"("expense_id");

-- CreateIndex
CREATE UNIQUE INDEX "ledger_transactions_fund_transfer_id_key" ON "ledger_transactions"("fund_transfer_id");

-- CreateIndex
CREATE UNIQUE INDEX "ledger_transactions_ledger_adjustment_id_key" ON "ledger_transactions"("ledger_adjustment_id");

-- CreateIndex
CREATE INDEX "ledger_transactions_tx_type_occurred_at_idx" ON "ledger_transactions"("tx_type", "occurred_at");

-- CreateIndex
CREATE INDEX "ledger_transactions_occurred_at_idx" ON "ledger_transactions"("occurred_at");

-- CreateIndex
CREATE INDEX "ledger_entries_fund_id_created_at_idx" ON "ledger_entries"("fund_id", "created_at");

-- CreateIndex
CREATE INDEX "ledger_entries_campaign_id_created_at_idx" ON "ledger_entries"("campaign_id", "created_at");

-- CreateIndex
CREATE INDEX "ledger_entries_transaction_id_idx" ON "ledger_entries"("transaction_id");

-- CreateIndex
CREATE INDEX "reconciliations_period_start_period_end_idx" ON "reconciliations"("period_start", "period_end");

-- CreateIndex
CREATE INDEX "reconciliations_status_idx" ON "reconciliations"("status");

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_fund_id_fkey" FOREIGN KEY ("fund_id") REFERENCES "funds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "campaigns"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_approval_evidence_file_id_fkey" FOREIGN KEY ("approval_evidence_file_id") REFERENCES "files"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_proof_file_id_fkey" FOREIGN KEY ("proof_file_id") REFERENCES "files"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_source_donation_id_fkey" FOREIGN KEY ("source_donation_id") REFERENCES "donations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_source_contribution_payment_id_fkey" FOREIGN KEY ("source_contribution_payment_id") REFERENCES "contribution_payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_recorded_by_user_id_fkey" FOREIGN KEY ("recorded_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fund_transfers" ADD CONSTRAINT "fund_transfers_source_fund_id_fkey" FOREIGN KEY ("source_fund_id") REFERENCES "funds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fund_transfers" ADD CONSTRAINT "fund_transfers_destination_fund_id_fkey" FOREIGN KEY ("destination_fund_id") REFERENCES "funds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fund_transfers" ADD CONSTRAINT "fund_transfers_recorded_by_user_id_fkey" FOREIGN KEY ("recorded_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_adjustments" ADD CONSTRAINT "ledger_adjustments_fund_id_fkey" FOREIGN KEY ("fund_id") REFERENCES "funds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_adjustments" ADD CONSTRAINT "ledger_adjustments_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "campaigns"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_adjustments" ADD CONSTRAINT "ledger_adjustments_reverses_transaction_id_fkey" FOREIGN KEY ("reverses_transaction_id") REFERENCES "ledger_transactions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_adjustments" ADD CONSTRAINT "ledger_adjustments_reverses_contribution_payment_id_fkey" FOREIGN KEY ("reverses_contribution_payment_id") REFERENCES "contribution_payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_adjustments" ADD CONSTRAINT "ledger_adjustments_evidence_file_id_fkey" FOREIGN KEY ("evidence_file_id") REFERENCES "files"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_adjustments" ADD CONSTRAINT "ledger_adjustments_recorded_by_user_id_fkey" FOREIGN KEY ("recorded_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_transactions" ADD CONSTRAINT "ledger_transactions_contribution_payment_id_fkey" FOREIGN KEY ("contribution_payment_id") REFERENCES "contribution_payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_transactions" ADD CONSTRAINT "ledger_transactions_donation_id_fkey" FOREIGN KEY ("donation_id") REFERENCES "donations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_transactions" ADD CONSTRAINT "ledger_transactions_refund_id_fkey" FOREIGN KEY ("refund_id") REFERENCES "refunds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_transactions" ADD CONSTRAINT "ledger_transactions_expense_id_fkey" FOREIGN KEY ("expense_id") REFERENCES "expenses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_transactions" ADD CONSTRAINT "ledger_transactions_fund_transfer_id_fkey" FOREIGN KEY ("fund_transfer_id") REFERENCES "fund_transfers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_transactions" ADD CONSTRAINT "ledger_transactions_ledger_adjustment_id_fkey" FOREIGN KEY ("ledger_adjustment_id") REFERENCES "ledger_adjustments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_transaction_id_fkey" FOREIGN KEY ("transaction_id") REFERENCES "ledger_transactions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_fund_id_fkey" FOREIGN KEY ("fund_id") REFERENCES "funds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "campaigns"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reconciliations" ADD CONSTRAINT "reconciliations_fund_id_fkey" FOREIGN KEY ("fund_id") REFERENCES "funds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reconciliations" ADD CONSTRAINT "reconciliations_evidence_file_id_fkey" FOREIGN KEY ("evidence_file_id") REFERENCES "files"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reconciliations" ADD CONSTRAINT "reconciliations_recorded_by_user_id_fkey" FOREIGN KEY ("recorded_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
