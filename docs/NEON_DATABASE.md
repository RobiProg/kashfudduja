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

## Milestone 1–2 Prisma schema & non-production Neon migrations (Migrations 01–11)
- `prisma/schema.prisma` defines **43 active models** (`42` Milestone 1 tables + Milestone 2 `RateLimitRecord`) and **35 active enums** (`34` Milestone 1 enums + Milestone 2 `SensitiveActionKey`) across Migrations 01–09 and Milestone 2 Migration 11 ownership boundaries, using `UUID` primary/foreign keys, `TIMESTAMPTZ(6)` timestamps, `DATE` calendar dates, and `NUMERIC(14,2)` (`@db.Decimal(14, 2)`) for all monetary amounts.
- **Approved Milestone 1–2 decisions reflected:** `POL-04` (`AssistanceRecord.expenseId` `1:1` `UNIQUE NOT NULL` FK -> `expenses.id` with 6 typed source FKs on `LedgerTransaction`), `POL-05` (mandatory committee approval evidence file: `refunds.approval_evidence_file_id` `NOT NULL` in Migration 06 and `expenses.approval_evidence_file_id IS NOT NULL` via Migration 10 `CHECK` for all committee-approved expenses including `BENEFICIARY_ASSISTANCE`; routine admin expenses `<= BDT 5,000` exempt), `POL-07` (conditional M1 non-production schema/migration baseline), `POL-14A` (`1..many` `Receipt` history with linear `replaces_receipt_id` chain), `POL-17A` non-production Neon architecture (dedicated non-prod Neon project in Singapore `ap-southeast-1` + Vercel `sin1`, root dev/staging baseline + temp migration test branches, separate prod project later), `POL-10` (`SensitiveActionKey` action-binding on `otp_challenges` in Migration 11), and `TECH-09` Option B (`rate_limit_records` in Migration 11).
- **Deferred entities still excluded until M5/M6:** `DonorAccessToken` (M5), `PaymentWebhookEvent` (M5), and `DurableJob` / `DurableJobStatus` (M5/M6).
- **Unresolved dependencies & non-production execution status:**
  - **`POL-03A/B/C` (Approved `2026-12-13` for M5):** `Expense.sourceDonationId` and `Expense.sourceContributionPaymentId` remain nullable; before M3/M5 expense execution, reviewed Migration 12 must patch `chk_expenses_amount_and_rules` (`C-01`, ensuring `GATEWAY_FEE` negative-balance overrides still require committee approval/evidence) and `kwoms_validate_donation_fund_campaign` (`C-04`, preventing non-Zakat donations into `Zakat Fund`).
  - **`POL-17A` & `TECH-02` Non-Production Verification (Verified):** SQL Migrations `01–11` are applied cleanly to the dedicated non-production Neon project (`aws-ap-southeast-1` Singapore, `neondb`), `prisma migrate status` confirms the schema is up to date via `DATABASE_URL_UNPOOLED` (with `.env.local` loaded quietly via `src/lib/env/load-local-env.ts` in `prisma.config.ts`), and `tests/db-invariants.integration.test.ts` & `tests/milestone2-auth.integration.test.ts` verify live pooled `@prisma/adapter-neon` runtime connectivity (`DATABASE_URL`), 43 tables, 35 enums, 33 Migration 10 triggers, CHECK/exclusion constraints, and Regular/Zakat/ledger/auth invariants inside rolled-back transactions (guarded against production targets). Production Neon project creation and migrations remain gated until Milestone 7.
  - **`POL-01` / `POL-02` / `POL-14B` (Approved `2026-12-13`):** `POL-01` (`Regular Fund`), `POL-02` (admin-configured in Settings prior to M4 obligations), and `POL-14B` (`KWOMS-YYYY-NNNNNN`) are approved; no guessed BDT rate seeds are created.
- **Prisma-enforced structural constraints (`prisma/schema.prisma`):**
  - **Deletion policies:** `onDelete: Restrict` on `AuditLog.actorUser` (avoiding conflict with `audit_logs` `BEFORE UPDATE OR DELETE` immutability trigger) and on all financial, evidence, attribution, membership, campaign/beneficiary/activity media, beneficiary document, and notification records so historical/archived records cannot be silently nulled or cascade-deleted. Only ephemeral `AuthSession` retains `Cascade` (on `user`) / `SetNull` (on `rotatedFromSession`).
  - **Same-member contribution integrity:** Composite unique keys (`@@unique([memberId, id])` on `ContributionPayment`, `ContributionObligation`, `ContributionCredit`; `@@unique([memberId, sourcePaymentId])` on `ContributionCredit`) paired with composite FKs on `ContributionAllocation`, `ContributionCredit`, and `ContributionCreditAllocation` prevent cross-member allocations or credits.
  - **Append-only contribution allocation reversals & replacements:** `ContributionAllocation` (`reversesAllocationId` `@unique`, `replacesAllocationId` `@unique` with composite same-member/payment/obligation and same-member/payment FKs) and `ContributionCreditAllocation` (`reversesCreditAllocationId` `@unique`, `replacesCreditAllocationId` `@unique` with composite FKs) prevent >1 reversal or >1 replacement per original allocation. `LedgerAdjustment.reversesContributionPaymentId` (`@unique`) links full payment-level ledger reversals.
  - **Priority & effective-date uniqueness + integer month alignment:** `ContributionPaymentTarget` (`@@unique([contributionPaymentId, priorityOrder])`), `ContributionCreditTarget` (`@@unique([creditId, priorityOrder])`), `Member` integer `(obligationStartYear, obligationStartMonth)`, and `SystemSettingHistory` composite FK `[settingId, settingKey] -> SystemSetting[id, key]` + `@@unique([settingId, effectiveFrom])`.
- **SQL-only invariants implemented in reviewed Migration 10 (`20261206000010_10_indexes_checks_and_triggers`):** Partial unique indexes (single active admin, max 1 `ACTIVE` receipt per source, gateway-fee source indexes, active un-reversed allocation uniqueness, reminder deduplication), `CHECK` constraints (including `obligation_start_month BETWEEN 1 AND 12`, `obligation_month BETWEEN 1 AND 12`, `priority_order > 0`, 6-way `ledger_transactions` source XOR, `payment_attempts`/`receipts` source XOR, positive amounts, and `POL-05` mandatory `approval_evidence_file_id IS NOT NULL` on committee-approved expenses), `receipt_number_seq` (installed in Migration 06), `audit_logs` immutability triggers, `SystemSettingHistory` `btree_gist` non-overlapping effective-date exclusion constraint (`EXCLUDE USING gist ("setting_id" WITH =, tstzrange("effective_from", COALESCE("effective_to", 'infinity'::timestamptz), '[)') WITH &&)`), cross-table `BENEFICIARY_ASSISTANCE` / `DEFERRABLE` triggers, and **full-reversal-only contribution reversal enforcement** (`LedgerAdjustment.reversesContributionPaymentId` must reverse the full `ContributionPayment.amount` with `direction = 'DEBIT'`, matching `reversesTransactionId`, and atomically mark the payment, all its `ContributionAllocation` rows, and any linked `ContributionCredit` / `ContributionCreditAllocation` rows reversed while recalculating `ContributionObligation` balances).
