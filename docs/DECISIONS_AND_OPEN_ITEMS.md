# Architecture Decision and Open-Item Register

## Confirmed change in this initiative
- The entire product will be implemented in **Next.js**.
- Next.js App Router + TypeScript is the application framework.
- Next.js Route Handlers expose the REST API under `/api/v1`.
- Server-only TypeScript domain/service modules own business logic and authorization.
- Express is removed; no separate backend service.
- Application deployment target is Vercel.
- Database remains PostgreSQL, hosted on Neon.
- Prisma remains the ORM.

## Superseded architecture statements
The following statements in older project materials are superseded by this initiative:
- Next.js frontend + Express backend.
- Express as the authoritative business-logic boundary.
- Separate always-running worker process.
- Linux VPS + Nginx reverse proxy + process manager for application hosting.

## Resolved Milestone 1 decisions (2026-12-06)
Recorded as approved by **Md Robi** (`Role: Admin`, `Approval date: 2026-12-06`):
- **Assistance-to-expense linkage (`POL-04` — Resolved / APPROVED, 2026-12-06):** `AssistanceRecord` is modeled as a strict `1:1` specialization of `Expense` (`assistance_records.expense_id` `UNIQUE NOT NULL` referencing `expenses.id`, `expenses.category = 'BENEFICIARY_ASSISTANCE'`), producing a single `ASSISTANCE` ledger debit.
- **Conditional Milestone 1 baseline sign-off (`POL-07` — Resolved for M1 / APPROVED — Conditional M1 Baseline, 2026-12-06):** Conditional baseline approval granted for `PRD v1.1` and `SRS v2.1` authorizing Milestone 1 non-production schema and migration development only, adopting the unified 3-role approval table (`Organization representative: Md Robi`, `Project owner: Md Robi`, `Technical lead: Md Robi`). Milestone 2–7 `TBD` policies and final production release remain gated.
- **Receipt history cardinality (`POL-14A` — Resolved / APPROVED, 2026-12-06):** `Donation -> Receipt` and `ContributionPayment -> Receipt` use `1..many` historical records (`ACTIVE | SUPERSEDED | CANCELLED`), at most one `ACTIVE` receipt per source, and a linear `replaces_receipt_id` chain. (`POL-14B` receipt numbering format and replacement/reissue/cancellation wording remains **Undecided** and deferred to Milestone 5.)
- **Committee approval evidence format (`POL-05` / `TBD-14` — Resolved / APPROVED, 2026-12-06):** Approval evidence files are **mandatory** for all refunds (`refunds.approval_evidence_file_id NOT NULL`) and all expenses requiring committee approval including beneficiary assistance (`Migration 10 CHECK`), alongside mandatory committee approval reference and date. Routine expenses approved by the admin within the BDT 5,000 threshold do not require committee approval evidence files. Evidence retention policy remains aligned with `POL-18` (M7).
- **Non-production Neon setup & region (`POL-17A` — Non-Prod Architecture APPROVED, 2026-12-06; Non-Prod Verified):** Dedicated non-production Neon project (Singapore `aws-ap-southeast-1`; Vercel Functions in `sin1`), root branch as shared development/staging baseline with temporary branches for migration testing, separate production Neon project when production is approved, `DATABASE_URL` pooled runtime + `DATABASE_URL_UNPOOLED` direct migration connection. Non-production Migrations 01–10 are applied and verified via `prisma migrate status` and live database invariant tests (`TECH-02`); no production DB creation or migration is authorized.

## Deferred and unresolved business decisions still requiring explicit owner confirmation
Do not treat prior assistant recommendations as approved:
- Initial designated permanent fund for monthly contributions (`POL-01` / `TBD-01`).
- Initial monthly contribution amount (`POL-02`).
- OTP validity, resend cooldown, maximum attempts, length/format (`POL-08` / `TBD-02`).
- Session idle/absolute lifetime and SameSite policy (`POL-09` / `TBD-03`).
- Final sensitive-action catalogue and fresh-OTP timeout (`POL-10` / `TBD-04`).
- Initial admin identity and recovery custodians (`POL-11` / `TBD-13`).
- Donor receipt access channel: secure SMS link/OTP versus email (`POL-15`).
- Receipt numbering format and replacement/reissue/cancellation wording (`POL-14B` / `TBD-10`; deferred to Milestone 5 — `POL-14A` structure resolved 2026-12-06).
- File MIME types, sizes and upload limits (`POL-16` / `TBD-05`).
- Personal-data retention/anonymization policy (`POL-18` / `TBD-06`).
- Backup retention, RPO and RTO (`POL-19` / `TBD-07`).
- SMS provider/sender identity/templates (`POL-12` / `TBD-08`).
- Payment provider, credentials and callback contract (SSLCommerz was planned, not confirmed integrated) (`POL-13` / `TBD-09`).
- Gateway fee accounting policy: source scope (`POL-03A`), > BDT 5,000 approval threshold (`POL-03B`), and treatment of fees on Zakat donations (`POL-03C`).
- Production domain/DNS and production Neon project provisioning (`POL-17A` M7 production gate; non-prod Neon architecture approved 2026-12-06).
- Vercel-compatible durable job/queue provider (`POL-17C` / `TBD-15`).
- Private object-storage vendor (`POL-17B` / `TBD-15`).
- Committee approval evidence retention period (`POL-18` / `TBD-14`; `POL-05` file optionality resolved 2026-12-06).
- Performance test conditions (`DEF-02` / `TBD-11`).
- Final unconditional / production organizational sign-off of PRD v1.1 and SRS v2.1 (`POL-07` M7 production gate; conditional M1 baseline resolved 2026-12-06).
- Official logo, brand assets, color palette, typography, and public copy (`DEF-01` / `TBD-12`).
- Expense anti-splitting enforcement mechanism (`POL-06` / `FR-11-07`).

## Technical implementation decisions to validate before coding
- Current Next.js and Prisma versions supported by Vercel runtime (`TECH-01`).
- Neon pooled runtime driver/adapter and direct migration URL (`TECH-02`).
- Cookie domain, Secure, HttpOnly, SameSite and CSRF strategy for production domain (`TECH-03`).
- Durable job provider and retry/dead-letter design (`TECH-04`).
- Vercel Cron schedule constraints and execution duration (`TECH-05`).
- Whether PDF generation fits function limits or needs an external renderer (`TECH-06`).
- Private object storage upload/download pattern and signed URL TTL (`TECH-07`).
- Webhook signature verification and idempotency strategy per payment provider (`TECH-08`).
- Managed edge/serverless rate-limiting provider versus Neon `RateLimitRecord` fallback (`TECH-09`).

## Governance
When a policy is ambiguous, stop and ask. Do not silently pick a convenient technical interpretation for financial or security behavior.

For milestone blocking classifications (`Blocks Milestone 0`, `Blocks a later milestone`, `Can be deferred`, `Requires technical validation`) and cross-referenced `TBD-01`–`TBD-15` tracking, see `docs/DECISION_REGISTER.md`. For the Milestone 1 decision brief (`POL-01`, `POL-02`, `POL-05`, `POL-07`, `POL-17A`) and granular blocker reassessment, see `docs/MILESTONE_1_APPROVAL_BRIEF.md`. For the signed pre-schema approval record (`POL-04`, `POL-07`, `POL-14A`), see `docs/KWOMS_PRE_SCHEMA_APPROVAL_PACKAGE_ALL_THREE_APPROVED.md`.
