# Neon PostgreSQL + Prisma

## Database baseline
Neon PostgreSQL is the authoritative relational database. Prisma is used for typed access and migration management.

## Connection strategy
Use environment variables:
- `DATABASE_URL` – Neon pooled connection string for application runtime.
- `DATABASE_URL_UNPOOLED` – direct/unpooled connection string for Prisma CLI migrations and administrative operations where required.

Never commit real connection strings. Keep development, preview/staging and production credentials separate.

## Prisma requirements
- Use reviewed, version-controlled migrations.
- Do not use `prisma db push` as the production schema deployment process.
- Use exact decimal database types for money, e.g. `NUMERIC(14,2)` subject to approved precision.
- Use PostgreSQL constraints and reviewed SQL migrations for partial unique indexes, CHECK constraints and other invariants Prisma cannot fully express.
- Test migrations against a non-production Neon branch before production.
- Confirm the chosen Prisma version and Neon adapter/driver strategy before implementation; do not blindly copy old scaffold versions.

## Vercel connection safety
- Prefer pooled connections for request-driven runtime access.
- Use short transactions and avoid session-level assumptions.
- Do not rely on session-level advisory locks, temporary tables, LISTEN/NOTIFY or connection affinity unless the selected Neon connection mode explicitly supports the use case.
- Enforce allocation/refund/balance invariants with transactions, row-level locking and database constraints where appropriate.
- Do not hold database transactions open while calling payment, SMS or storage providers.

## Financial source of truth
Fund balances are derived from opening balances and confirmed ledger entries:
`Balance = Opening Balance + Credits - Debits`.
Campaign balances are filtered views of ledger entries, not duplicate money records.

## Milestone 1 Prisma schema baseline (Stage 1B — offline)
- `prisma/schema.prisma` defines **42 active Milestone 1 models** and **34 active enums** across Migrations 01–09 ownership boundaries, using `UUID` primary/foreign keys, `TIMESTAMPTZ(6)` timestamps, `DATE` calendar dates, and `NUMERIC(14,2)` (`@db.Decimal(14, 2)`) for all monetary amounts.
- **Approved pre-schema decisions reflected:** `POL-04` (`AssistanceRecord.expenseId` `1:1` `UNIQUE NOT NULL` FK -> `expenses.id` with 6 typed source FKs on `LedgerTransaction`), `POL-07` (conditional M1 non-production schema baseline), and `POL-14A` (`1..many` `Receipt` history with linear `replaces_receipt_id` chain).
- **Deferred entities excluded:** `DonorAccessToken` (M5), `PaymentWebhookEvent` (M5), `DurableJob` / `DurableJobStatus` (M5/M6), and `RateLimitRecord` (omitted under `TECH-09`).
- **Unresolved dependencies & provisional placeholders (no migrations created yet):**
  - **`POL-05` (Pending before Migrations 06/07/10):** `Refund.approvalEvidenceFileId` (`refunds.approval_evidence_file_id`) and `Expense.approvalEvidenceFileId` (`expenses.approval_evidence_file_id`) are kept as nullable (`String?`) placeholders in `prisma/schema.prisma`; final `NOT NULL` vs `NULLABLE` DDL/constraints remain unresolved until owner decision.
  - **`POL-03A/B/C` (Deferred to M5):** `Expense.sourceDonationId` and `Expense.sourceContributionPaymentId` remain nullable schema placeholders; XOR `CHECK` and partial unique indexes attach in Migration 10 / M5.
  - **`POL-17A` (Pending before live Neon execution):** No live database connection or migration execution is authorized yet.
  - **`POL-01`, `POL-02`, `POL-14B`:** Remain unseeded/deferred; no seed data or SQL migrations are authored in Stage 1B.
- **Prisma-enforced structural constraints (`prisma/schema.prisma`):**
  - **Deletion policies:** `onDelete: Restrict` on `AuditLog.actorUser` (avoiding conflict with `audit_logs` `BEFORE UPDATE OR DELETE` immutability trigger) and on all financial, evidence, attribution, membership, campaign/beneficiary/activity media, beneficiary document, and notification records so historical/archived records cannot be silently nulled or cascade-deleted. Only ephemeral `AuthSession` retains `Cascade` (on `user`) / `SetNull` (on `rotatedFromSession`).
  - **Same-member contribution integrity:** Composite unique keys (`@@unique([memberId, id])` on `ContributionPayment`, `ContributionObligation`, `ContributionCredit`; `@@unique([memberId, sourcePaymentId])` on `ContributionCredit`) paired with composite FKs on `ContributionAllocation`, `ContributionCredit`, and `ContributionCreditAllocation` prevent cross-member allocations or credits.
  - **Append-only contribution allocation reversals & replacements:** `ContributionAllocation` (`reversesAllocationId` `@unique`, `replacesAllocationId` `@unique` with composite same-member/payment/obligation and same-member/payment FKs) and `ContributionCreditAllocation` (`reversesCreditAllocationId` `@unique`, `replacesCreditAllocationId` `@unique` with composite FKs) prevent >1 reversal or >1 replacement per original allocation. `LedgerAdjustment.reversesContributionPaymentId` (`@unique`) links full payment-level ledger reversals.
  - **Priority & effective-date uniqueness + integer month alignment:** `ContributionPaymentTarget` (`@@unique([contributionPaymentId, priorityOrder])`), `ContributionCreditTarget` (`@@unique([creditId, priorityOrder])`), `Member` integer `(obligationStartYear, obligationStartMonth)`, and `SystemSettingHistory` composite FK `[settingId, settingKey] -> SystemSetting[id, key]` + `@@unique([settingId, effectiveFrom])`.
- **SQL-only invariants deferred to reviewed Migrations 01–10 (cannot be expressed in Prisma):**
  - **Partial unique indexes:** Single active admin (`users(role) WHERE role = 'ADMIN' AND status = 'ACTIVE'`), max 1 `ACTIVE` receipt per donation/contribution (`uq_active_receipt_donation`, `uq_active_receipt_contribution`), gateway-fee source indexes (`expenses.source_donation_id`, `source_contribution_payment_id` `WHERE ... IS NOT NULL`), active un-reversed allocation uniqueness (`contribution_allocations` / `contribution_credit_allocations` where not reversed), and reminder deduplication (`notification_deliveries` where `obligation_id IS NOT NULL AND reminder_cycle IS NOT NULL`).
  - **`SystemSettingHistory` range non-overlap:** PostgreSQL `btree_gist` exclusion constraint (`EXCLUDE USING gist (setting_id WITH =, tstzrange(effective_from, COALESCE(effective_to, 'infinity'::timestamptz), '[)') WITH &&)`) plus `CHECK (effective_to IS NULL OR effective_to > effective_from)`.
  - **`CHECK` & sequence constraints:** Positive amounts (`> 0` on donations, payments, refunds, expenses, transfers, adjustments, ledger entries), `obligation_start_month BETWEEN 1 AND 12`, `obligation_month BETWEEN 1 AND 12`, `priority_order > 0`, `amount_paid <= amount_due`, `remaining_amount <= original_amount`, `payment_attempts`/`receipts` source XOR + `source_type` match, `ledger_transactions` 6-way source XOR + `tx_type` match, `receipts.replaces_receipt_id <> id`, `fund_transfers.source_fund_id <> destination_fund_id`, BDT 5,000 expense committee-approval `CHECK` (excl. M5 `GATEWAY_FEE` threshold), and `receipt_number_seq`.
  - **Triggers & transaction boundaries:** `audit_logs`, `ledger_transactions`, `ledger_entries`, `receipts`, `contribution_allocations`, and `contribution_credit_allocations` `BEFORE UPDATE OR DELETE` append-only immutability triggers; `POL-04` `BENEFICIARY_ASSISTANCE` cross-table / `DEFERRABLE` triggers; `POL-14A` same-source `SUPERSEDED` receipt replacement trigger; Zakat fund/campaign/transfer triggers; negative-balance guard; allocation/refund cap `DEFERRABLE` triggers with row-level `SELECT ... FOR UPDATE`; and **full-reversal-only contribution reversal enforcement** (a reversal allocation row must match `-original.amount`, cannot target another reversal row, a replacement allocation requires a prior reversal row for the replaced allocation, and a payment-level `LedgerAdjustment.reversesContributionPaymentId` must equal full `ContributionPayment.amount` with `direction = 'DEBIT'`, matching `reversesTransactionId`, and atomically insert full-reversal allocation rows for every positive allocation plus unwind linked `ContributionCredit` / `ContributionCreditAllocation` rows and recalculate `ContributionObligation` balances in one database transaction).
