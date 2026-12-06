-- KWOMS Milestone 1 Migration 05: Membership Applications, Members, and Contribution Accounting

-- CreateTable
CREATE TABLE "membership_applications" (
    "id" UUID NOT NULL,
    "applicant_name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "email" TEXT,
    "address" TEXT,
    "occupation" TEXT,
    "notes" TEXT,
    "status" "MembershipApplicationStatus" NOT NULL DEFAULT 'SUBMITTED',
    "reviewed_by_user_id" UUID,
    "reviewed_at" TIMESTAMPTZ(6),
    "review_notes" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "membership_applications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "members" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "membership_id" TEXT NOT NULL,
    "application_id" UUID,
    "full_name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "email" TEXT,
    "address" TEXT,
    "status" "MemberStatus" NOT NULL DEFAULT 'ACTIVE',
    "approved_at" TIMESTAMPTZ(6) NOT NULL,
    "obligation_start_year" INTEGER NOT NULL,
    "obligation_start_month" INTEGER NOT NULL,
    "status_effective_date" DATE,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contribution_obligations" (
    "id" UUID NOT NULL,
    "member_id" UUID NOT NULL,
    "obligation_year" INTEGER NOT NULL,
    "obligation_month" INTEGER NOT NULL,
    "amount_due" DECIMAL(14,2) NOT NULL,
    "amount_paid" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "status" "ContributionObligationStatus" NOT NULL DEFAULT 'PENDING',
    "generated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "contribution_obligations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contribution_payments" (
    "id" UUID NOT NULL,
    "member_id" UUID NOT NULL,
    "designated_fund_id" UUID NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "status" "PaymentVerificationStatus" NOT NULL DEFAULT 'PENDING',
    "offline_reference" TEXT,
    "proof_file_id" UUID,
    "verified_by_user_id" UUID,
    "verified_at" TIMESTAMPTZ(6),
    "rejection_reason" TEXT,
    "is_reversed" BOOLEAN NOT NULL DEFAULT false,
    "reversed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "contribution_payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contribution_payment_targets" (
    "id" UUID NOT NULL,
    "contribution_payment_id" UUID NOT NULL,
    "target_year" INTEGER NOT NULL,
    "target_month" INTEGER NOT NULL,
    "priority_order" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contribution_payment_targets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contribution_allocations" (
    "id" UUID NOT NULL,
    "member_id" UUID NOT NULL,
    "contribution_payment_id" UUID NOT NULL,
    "obligation_id" UUID NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "reverses_allocation_id" UUID,
    "replaces_allocation_id" UUID,
    "allocated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contribution_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contribution_credits" (
    "id" UUID NOT NULL,
    "member_id" UUID NOT NULL,
    "source_payment_id" UUID NOT NULL,
    "original_amount" DECIMAL(14,2) NOT NULL,
    "remaining_amount" DECIMAL(14,2) NOT NULL,
    "is_reversed" BOOLEAN NOT NULL DEFAULT false,
    "reversed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "contribution_credits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contribution_credit_targets" (
    "id" UUID NOT NULL,
    "credit_id" UUID NOT NULL,
    "target_year" INTEGER NOT NULL,
    "target_month" INTEGER NOT NULL,
    "priority_order" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contribution_credit_targets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contribution_credit_allocations" (
    "id" UUID NOT NULL,
    "member_id" UUID NOT NULL,
    "credit_id" UUID NOT NULL,
    "obligation_id" UUID NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "reverses_credit_allocation_id" UUID,
    "replaces_credit_allocation_id" UUID,
    "allocated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contribution_credit_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "membership_applications_status_created_at_idx" ON "membership_applications"("status", "created_at");

-- CreateIndex
CREATE INDEX "membership_applications_phone_idx" ON "membership_applications"("phone");

-- CreateIndex
CREATE UNIQUE INDEX "members_user_id_key" ON "members"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "members_membership_id_key" ON "members"("membership_id");

-- CreateIndex
CREATE UNIQUE INDEX "members_application_id_key" ON "members"("application_id");

-- CreateIndex
CREATE INDEX "members_status_idx" ON "members"("status");

-- CreateIndex
CREATE INDEX "contribution_obligations_obligation_year_obligation_month_s_idx" ON "contribution_obligations"("obligation_year", "obligation_month", "status");

-- CreateIndex
CREATE UNIQUE INDEX "contribution_obligations_member_id_id_key" ON "contribution_obligations"("member_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "contribution_obligations_member_id_obligation_year_obligati_key" ON "contribution_obligations"("member_id", "obligation_year", "obligation_month");

-- CreateIndex
CREATE INDEX "contribution_payments_member_id_created_at_idx" ON "contribution_payments"("member_id", "created_at");

-- CreateIndex
CREATE INDEX "contribution_payments_status_created_at_idx" ON "contribution_payments"("status", "created_at");

-- CreateIndex
CREATE INDEX "contribution_payments_designated_fund_id_idx" ON "contribution_payments"("designated_fund_id");

-- CreateIndex
CREATE UNIQUE INDEX "contribution_payments_member_id_id_key" ON "contribution_payments"("member_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "contribution_payment_targets_contribution_payment_id_target_key" ON "contribution_payment_targets"("contribution_payment_id", "target_year", "target_month");

-- CreateIndex
CREATE UNIQUE INDEX "contribution_payment_targets_contribution_payment_id_priori_key" ON "contribution_payment_targets"("contribution_payment_id", "priority_order");

-- CreateIndex
CREATE UNIQUE INDEX "contribution_allocations_reverses_allocation_id_key" ON "contribution_allocations"("reverses_allocation_id");

-- CreateIndex
CREATE UNIQUE INDEX "contribution_allocations_replaces_allocation_id_key" ON "contribution_allocations"("replaces_allocation_id");

-- CreateIndex
CREATE INDEX "contribution_allocations_contribution_payment_id_obligation_idx" ON "contribution_allocations"("contribution_payment_id", "obligation_id");

-- CreateIndex
CREATE INDEX "contribution_allocations_member_id_allocated_at_idx" ON "contribution_allocations"("member_id", "allocated_at");

-- CreateIndex
CREATE INDEX "contribution_allocations_obligation_id_idx" ON "contribution_allocations"("obligation_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_contrib_alloc_mpo_id" ON "contribution_allocations"("member_id", "contribution_payment_id", "obligation_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_contrib_alloc_mpo_rev" ON "contribution_allocations"("member_id", "contribution_payment_id", "obligation_id", "reverses_allocation_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_contrib_alloc_mp_id" ON "contribution_allocations"("member_id", "contribution_payment_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_contrib_alloc_mp_rep" ON "contribution_allocations"("member_id", "contribution_payment_id", "replaces_allocation_id");

-- CreateIndex
CREATE UNIQUE INDEX "contribution_credits_source_payment_id_key" ON "contribution_credits"("source_payment_id");

-- CreateIndex
CREATE INDEX "contribution_credits_member_id_remaining_amount_idx" ON "contribution_credits"("member_id", "remaining_amount");

-- CreateIndex
CREATE UNIQUE INDEX "contribution_credits_member_id_id_key" ON "contribution_credits"("member_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "contribution_credits_member_id_source_payment_id_key" ON "contribution_credits"("member_id", "source_payment_id");

-- CreateIndex
CREATE UNIQUE INDEX "contribution_credit_targets_credit_id_target_year_target_mo_key" ON "contribution_credit_targets"("credit_id", "target_year", "target_month");

-- CreateIndex
CREATE UNIQUE INDEX "contribution_credit_targets_credit_id_priority_order_key" ON "contribution_credit_targets"("credit_id", "priority_order");

-- CreateIndex
CREATE UNIQUE INDEX "contribution_credit_allocations_reverses_credit_allocation__key" ON "contribution_credit_allocations"("reverses_credit_allocation_id");

-- CreateIndex
CREATE UNIQUE INDEX "contribution_credit_allocations_replaces_credit_allocation__key" ON "contribution_credit_allocations"("replaces_credit_allocation_id");

-- CreateIndex
CREATE INDEX "contribution_credit_allocations_credit_id_obligation_id_idx" ON "contribution_credit_allocations"("credit_id", "obligation_id");

-- CreateIndex
CREATE INDEX "contribution_credit_allocations_member_id_allocated_at_idx" ON "contribution_credit_allocations"("member_id", "allocated_at");

-- CreateIndex
CREATE INDEX "contribution_credit_allocations_obligation_id_idx" ON "contribution_credit_allocations"("obligation_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_credit_alloc_mco_id" ON "contribution_credit_allocations"("member_id", "credit_id", "obligation_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_credit_alloc_mco_rev" ON "contribution_credit_allocations"("member_id", "credit_id", "obligation_id", "reverses_credit_allocation_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_credit_alloc_mc_id" ON "contribution_credit_allocations"("member_id", "credit_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_credit_alloc_mc_rep" ON "contribution_credit_allocations"("member_id", "credit_id", "replaces_credit_allocation_id");

-- AddForeignKey
ALTER TABLE "membership_applications" ADD CONSTRAINT "membership_applications_reviewed_by_user_id_fkey" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "members" ADD CONSTRAINT "members_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "members" ADD CONSTRAINT "members_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "membership_applications"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contribution_obligations" ADD CONSTRAINT "contribution_obligations_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "members"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contribution_payments" ADD CONSTRAINT "contribution_payments_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "members"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contribution_payments" ADD CONSTRAINT "contribution_payments_designated_fund_id_fkey" FOREIGN KEY ("designated_fund_id") REFERENCES "funds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contribution_payments" ADD CONSTRAINT "contribution_payments_proof_file_id_fkey" FOREIGN KEY ("proof_file_id") REFERENCES "files"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contribution_payments" ADD CONSTRAINT "contribution_payments_verified_by_user_id_fkey" FOREIGN KEY ("verified_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contribution_payment_targets" ADD CONSTRAINT "contribution_payment_targets_contribution_payment_id_fkey" FOREIGN KEY ("contribution_payment_id") REFERENCES "contribution_payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contribution_allocations" ADD CONSTRAINT "fk_contrib_alloc_member_payment" FOREIGN KEY ("member_id", "contribution_payment_id") REFERENCES "contribution_payments"("member_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contribution_allocations" ADD CONSTRAINT "fk_contrib_alloc_member_obligation" FOREIGN KEY ("member_id", "obligation_id") REFERENCES "contribution_obligations"("member_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contribution_allocations" ADD CONSTRAINT "fk_contrib_alloc_reverses" FOREIGN KEY ("member_id", "contribution_payment_id", "obligation_id", "reverses_allocation_id") REFERENCES "contribution_allocations"("member_id", "contribution_payment_id", "obligation_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contribution_allocations" ADD CONSTRAINT "fk_contrib_alloc_replaces" FOREIGN KEY ("member_id", "contribution_payment_id", "replaces_allocation_id") REFERENCES "contribution_allocations"("member_id", "contribution_payment_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contribution_credits" ADD CONSTRAINT "contribution_credits_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "members"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contribution_credits" ADD CONSTRAINT "contribution_credits_member_id_source_payment_id_fkey" FOREIGN KEY ("member_id", "source_payment_id") REFERENCES "contribution_payments"("member_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contribution_credit_targets" ADD CONSTRAINT "contribution_credit_targets_credit_id_fkey" FOREIGN KEY ("credit_id") REFERENCES "contribution_credits"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contribution_credit_allocations" ADD CONSTRAINT "fk_credit_alloc_member_credit" FOREIGN KEY ("member_id", "credit_id") REFERENCES "contribution_credits"("member_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contribution_credit_allocations" ADD CONSTRAINT "fk_credit_alloc_member_obligation" FOREIGN KEY ("member_id", "obligation_id") REFERENCES "contribution_obligations"("member_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contribution_credit_allocations" ADD CONSTRAINT "fk_credit_alloc_reverses" FOREIGN KEY ("member_id", "credit_id", "obligation_id", "reverses_credit_allocation_id") REFERENCES "contribution_credit_allocations"("member_id", "credit_id", "obligation_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contribution_credit_allocations" ADD CONSTRAINT "fk_credit_alloc_replaces" FOREIGN KEY ("member_id", "credit_id", "replaces_credit_allocation_id") REFERENCES "contribution_credit_allocations"("member_id", "credit_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
