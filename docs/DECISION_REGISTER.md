# KWOMS Decision Register & Milestone Classification

This register consolidates all unresolved organizational, financial, privacy, security, vendor, and technical validation items from:
- `source_documents/KWOMS_Project_Brief_PRD_v1.1_Nextjs_Vercel.docx` (Section 9, `TBD-01`–`TBD-15`)
- `source_documents/KWOMS_SRS_v2.1_Nextjs_Vercel.docx` (Appendix C.1 and functional/non-functional cross-references)
- `docs/DECISIONS_AND_OPEN_ITEMS.md`

**Governance rule:** Every unresolved organizational, financial, privacy, and security policy remains **UNDECIDED** until explicitly confirmed by the project owner. Do not invent defaults or treat prior recommendations as approved.

> **Milestone 1 Approval Brief:** For decision options, trade-offs, Milestone 1 migration boundaries, verified Neon/Vercel region options, and the formal sign-off record, see [`docs/MILESTONE_1_APPROVAL_BRIEF.md`](./MILESTONE_1_APPROVAL_BRIEF.md).

---

## Summary: Current Gate Status & Accepted Technical Boundaries

- **Milestone 0 (Foundation):** Completed and approved.
- **Pre-Schema Organizational Approvals (`POL-04`, `POL-07`, `POL-14A`):** **Approved on 2026-12-06** by **Md Robi** (`Role: Admin`; and for `POL-07`, fulfilling `Organization representative`, `Project owner`, and `Technical lead`) in [`docs/KWOMS_PRE_SCHEMA_APPROVAL_PACKAGE_ALL_THREE_APPROVED.md`](./KWOMS_PRE_SCHEMA_APPROVAL_PACKAGE_ALL_THREE_APPROVED.md). This satisfies the minimum pre-schema gate for initial `prisma/schema.prisma` authoring (Milestone 1 non-production schema only; Milestone 2–7 `TBD` policies and production release remain gated).
- **Conceptual Data Model Review & Dependency Reconciliation:** Completed and accepted as technical architecture boundaries:
  - **Minimum owner approvals before initial `prisma/schema.prisma` authoring:** **`POL-07`** (conditional M1 baseline), **`POL-04`** (`1:1 AssistanceRecord -> Expense`), and **`POL-14A`** (`1..many` receipt history, max 1 `ACTIVE`) — **all 3 approved on 2026-12-06**.
  - **Additional Milestone 1 migration / Neon execution gates (still UNDECIDED):** **`POL-05`** (before Migration 06/07/10 if `approval_evidence_file_id` nullability is in DDL) and **`POL-17A`** (non-prod Neon branch before executing live Milestone 1 migrations).
  - **2-source mutually exclusive gateway-fee schema structure (`expenses.source_donation_id` + `source_contribution_payment_id`):** Accepted as a Milestone 1 technical schema decision (`Migration 07` / `Migration 10`), not approval of `POL-03A` business policy. **`POL-03A`**, **`POL-03B`**, and **`POL-03C`** remain unresolved and safely deferred to **Milestone 5**. The general BDT 5,000 expense approval rule (`FR-11-04`) remains distinct from `POL-03B`, and beneficiary assistance retains its existing mandatory committee approval policy (`FR-11-06`, `FR-13-04`).
  - **`POL-04` Migration 07/08 separation:** `Migration 07` creates `expenses` with zero references to `assistance_records`; `Migration 08` creates `assistance_records` and installs the `expense_id` FK $\rightarrow$ `expenses(id)`; `Migration 10` installs the cross-table `BENEFICIARY_ASSISTANCE` category trigger.
  - **Deferred operational entities:** `SystemSettingHistory` (M03), `ContributionCreditTarget` (M05), and `IdempotencyRecord` (M06) remain in Milestone 1. `DonorAccessToken` (M5), `PaymentWebhookEvent` (M5), `DurableJob` (M5/M6), and `RateLimitRecord` (omitted under `TECH-09` unless M2 selects Neon fallback) are **deferred**, and their enums (`DurableJobStatus`, etc.), indexes, `CHECK`s, and triggers are excluded from Milestone 1 Migrations 01, 06, 09, and 10.

---

## 1. Blocks Milestone 0

No organizational, financial, privacy, or security policy decision blocked Milestone 0 (`prompts/01_MILESTONE_ZERO.md`), which is completed and approved.

---

## 2. Blocks a Later Milestone

Items marked **Approved** below reflect explicit owner sign-off in [`docs/KWOMS_PRE_SCHEMA_APPROVAL_PACKAGE_ALL_THREE_APPROVED.md`](./KWOMS_PRE_SCHEMA_APPROVAL_PACKAGE_ALL_THREE_APPROVED.md). All other items below remain **UNDECIDED — Pending Owner Confirmation** (any `[PROPOSED]` note is a non-binding proposal only).

| Register ID | Source Ref | Unresolved Item | Status | Granular Milestone Gate Classification | Notes / Dependency Impact |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **POL-01** | PRD `TBD-01`, SRS App. C.1 | Initial designated permanent fund for monthly contributions | Undecided (`Regular Fund` `[PROPOSED]`) | **Safely deferrable to M1 seed / M4** | Does not block initial `schema.prisma` or Migrations 01–10 DDL; required before baseline `SystemSettingHistory` seed (if seeded in M1) and M4 verified contributions (`FR-05-18`, `FR-09-05`). |
| **POL-02** | `DECISIONS_AND_OPEN_ITEMS.md` *(proposed PRD `TBD-16` & SRS App. C.1 row)* | Initial monthly contribution amount (BDT) | Undecided | **Safely deferrable to M4** *(or M1 seed if included)* | Does not block initial `schema.prisma` or Migrations 01–10 DDL; required before live obligation generation (`FR-05-01`, `FR-18-01`). |
| **POL-03A** | `DECISIONS_AND_OPEN_ITEMS.md`, `FR-12-05`, `BR-48` | Gateway-fee source scope (donations only vs donations + online contributions) | Undecided | **Safely deferrable to Milestone 5** *(schema structure accepted as M1 implementation decision)* | Retaining both mutually exclusive nullable FKs (`source_donation_id`, `source_contribution_payment_id`) on `expenses` in Migration 07/10 keeps the business policy unresolved until M5 without blocking M1. |
| **POL-03B** | `FR-11-04`, `FR-12-05` | Committee approval threshold for `GATEWAY_FEE` expenses > BDT 5,000 | Undecided | **Safely deferrable to Milestone 5** | Migration 10 enforces the BDT 5,000 committee approval `CHECK` on `OPERATIONAL`, `BENEFICIARY_ASSISTANCE`, and `OTHER` expenses; any `GATEWAY_FEE` threshold/exemption check attaches in M5 when online fees become active. |
| **POL-03C** | `DECISIONS_AND_OPEN_ITEMS.md`, `FR-12-05` | Fund absorbing gateway fees on Zakat donations | Undecided (`Regular Fund` `[PROPOSED]`) | **Safely deferrable to Milestone 5** | Affects M5 runtime payment settlement service only; `expenses.fund_id` accepts any active permanent fund. |
| **POL-04** | `DECISIONS_AND_OPEN_ITEMS.md`, `FR-11-06`, `FR-13-05` | Assistance-to-expense linkage and exact ledger posting representation | **Approved** (`Md Robi`, Role: `Admin`, Date: `2026-12-06`). Approved wording: strict `1:1` specialization of `Expense` (`assistance_records.expense_id` `UNIQUE NOT NULL` -> `expenses.id`, `expenses.category = 'BENEFICIARY_ASSISTANCE'`), one `Expense` (`CONFIRMED`, mandatory external committee approval), one `AssistanceRecord`, and one `LedgerTransaction` (`tx_type = 'ASSISTANCE'`) with one fund `DEBIT` `LedgerEntry`. | **Satisfied for M1 schema design**; governs **Migrations 07/08/10** | `assistance_records.expense_id` (`UNIQUE NOT NULL` FK -> `expenses.id`, installed in M08) and `ledger_transactions` source columns confirmed. |
| **POL-05** | PRD `TBD-14` | Committee approval evidence format and retention | Undecided *(mandatory ref/date, optional file `[PROPOSED]`)* | **Required before Migration 06 / 07 / 10** *(for `approval_evidence_file_id` nullability)* | Initial models include the columns; confirming optional vs mandatory file gates `NOT NULL`/`CHECK` on `refunds` (M06) and `expenses` (M07/M10). Retention aligns with M7/`POL-18`. |
| **POL-06** | SRS `FR-11-07` | Expense anti-splitting enforcement mechanism | Undecided | **Blocks Milestone 3** (expenses) | Policy prohibits splitting above BDT 5,000; owner must confirm audit/warning vs programmatic blocking rule. |
| **POL-07** | PRD Sec. 10, SRS Doc Control / Approval | Formal organizational sign-off of PRD v1.1 and SRS v2.1 approval tables | **Approved (Conditional M1 Baseline)** (`Md Robi`, Role: `Admin` — holding `Organization representative`, `Project owner`, and `Technical lead`; Date: `2026-12-06`). Approved wording: conditional organizational baseline approval of `PRD v1.1` and `SRS v2.1` for Milestone 1 non-production database schema and migration development, keeping all Milestone 2–7 unresolved policies gated in `docs/DECISION_REGISTER.md` and adopting the unified 3-role table (`Organization representative`, `Project owner`, `Technical lead`). | **Satisfied for M1 non-prod schema/migrations**; **Blocks M7** (production release) | Authorizes M1 non-production schema and migration baseline only. Milestone 2–7 `TBD` policies and production deployment remain gated. *(Source `.docx` files remain unmodified.)* |
| **POL-08** | PRD `TBD-02`, SRS App. C.1 | OTP validity, resend cooldown, maximum attempts, and length/format | Undecided | **Blocks Milestone 2** (auth) | Required before production OTP issuance/verification behavior. |
| **POL-09** | PRD `TBD-03`, SRS App. C.1 | Session duration, idle timeout, absolute lifetime, and `SameSite` policy | Undecided | **Blocks Milestone 2** (sessions) | Also paired with `TECH-03` cookie/CSRF validation. |
| **POL-10** | PRD `TBD-04`, SRS App. C.1 | Final sensitive-action catalogue and fresh-OTP re-authentication timeout | Undecided | **Blocks Milestone 2** (auth guard), **Milestone 3**, **Milestone 5**, **Milestone 7** | Includes confirming fresh OTP on negative-balance override (`BUSINESS_RULES.md` vs `FR-11-09`) and handover/adjustments. |
| **POL-11** | PRD `TBD-13` | Initial active administrator identity and emergency recovery custodians | Undecided | **Blocks Milestone 2** (admin bootstrap/handover) & **Milestone 7** (production) | Required for single-active-admin bootstrap and recovery flows (`BR-04`, `BR-57`). |
| **POL-12** | PRD `TBD-08`, SRS App. C.1 | SMS provider, sender identity, and approved templates | Undecided | **Blocks Milestone 2** (live OTP) & **Milestone 6** (reminders) | Credentials isolated per environment; templates needed for OTP and 25th/5th/15th reminders. |
| **POL-13** | PRD `TBD-09`, SRS App. C.1 | Payment provider(s), credentials, callback contract, and integration flow (SSLCommerz planned, not confirmed integrated) | Undecided | **Blocks Milestone 5** (donations, online contributions & `payment_webhook_events` migration) | Also paired with `TECH-08`. |
| **POL-14A** | PRD `TBD-10`, `FR-16-03`, SRS `9.3` | Receipt history cardinality (`1..many`), one-active-receipt constraint, and linear `replaces_receipt_id` DB structure | **Approved** (`Md Robi`, Role: `Admin`, Date: `2026-12-06`). Approved wording: model `Donation -> Receipt` and `ContributionPayment -> Receipt` as `1` to `0..*` (`1..many`) historical records (`Receipt.status`: `ACTIVE | SUPERSEDED | CANCELLED`), enforcing a linear self-referencing replacement chain (`replaces_receipt_id` `UNIQUE`, `id <> replaces_receipt_id`, same parent source) and PostgreSQL partial unique indexes allowing at most one `ACTIVE` receipt per donation (`uq_active_receipt_donation`) and per contribution payment (`uq_active_receipt_contribution`). | **Satisfied for M1 schema design**; governs **Migration 06 / 10** | Reconciles `FR-16-03` with SRS 9.3 (`SRS DOCX` remains unmodified at `1 to 0..1` pending separate edit). **`POL-14B`** (receipt numbering format and reissue/cancellation wording) remains **Undecided** and deferred to **Milestone 5**. |
| **POL-14B** | PRD `TBD-10`, SRS App. C.1, `FR-16-02` | Receipt numbering format and replacement/reissue/cancellation wording | Undecided (`KWOMS-YYYY-NNNNNN` `[PROPOSED]`) | **Safely deferrable to Milestone 5** (receipt generation) | Migration 06 uses `receipt_number TEXT UNIQUE` + DB sequence without hardcoding display wording/regex. |
| **POL-15** | `DECISIONS_AND_OPEN_ITEMS.md`, SRS `FR-16-04` | Donor receipt access channel: secure SMS link/OTP versus email | Undecided *(SMS OTP or link `[PROPOSED]`)* | **Blocks Milestone 5** *(and M5 `donor_access_tokens` migration)* | Email is not approved for Version 1 (SRS Sec. 13). `donor_access_tokens` is deferred out of M1 to M5. |
| **POL-16** | PRD `TBD-05`, SRS App. C.1 | Allowed file MIME types, maximum file sizes, and upload limits | Undecided | **Blocks Milestone 5** (offline payment proof) & **Milestone 6** (private docs/media) | Governs client/server upload validation and object-storage policy (`TECH-07`). |
| **POL-17A** | PRD `TBD-15`, `DECISIONS_AND_OPEN_ITEMS.md`, `NEON_DATABASE.md` | Neon project, environment isolation, co-located hosting/DB region, domain/DNS, and non-production branch strategy | Undecided | **Required before executing live M1 Neon migrations** & **Blocks Milestone 7** (production domain/DNS) | Schema authoring can start offline, but executing/testing M1 migrations requires a provisioned non-prod Neon branch (`DATABASE_URL` + `DATABASE_URL_UNPOOLED`). |
| **POL-17B** | PRD `TBD-15`, `DECISIONS_AND_OPEN_ITEMS.md`, SRS `5.5` | Private S3-compatible object-storage vendor | Undecided | **Blocks Milestone 5** (offline proofs) & **Milestone 6** (beneficiary docs/media, expense proofs) | Pairs with `files` composite uniqueness `(storage_provider, bucket_name, bucket_key)` and `TECH-07`. |
| **POL-17C** | PRD `TBD-15`, `DECISIONS_AND_OPEN_ITEMS.md`, `VERCEL_RUNTIME.md` | Vercel-compatible durable job/queue provider | Undecided | **Blocks Milestone 5/6** (async PDFs, `durable_jobs` migration & scheduled reminder dispatch) | `durable_jobs` table and its indexes/triggers are deferred out of M1 to M5/M6 alongside `TECH-04`/`TECH-05`. |
| **POL-18** | PRD `TBD-06`, SRS App. C.1 | Personal-data retention, anonymization, and deletion policy | Undecided | **Blocks Milestone 7** (production compliance) | Confirmed financial/audit history is never deleted (`FR-12-08`, `FR-17-04`); non-financial PII retention requires organizational/legal approval. |
| **POL-19** | PRD `TBD-07`, SRS App. C.1 | Backup retention, RPO, and RTO | Undecided | **Blocks Milestone 7** (backup/restore verification `AC-21`) | Required before production release (`NFR-6-03`). |

*(Note: `POL-03` was split into `POL-03A/B/C`, `POL-14` into `POL-14A/B`, and `POL-17` into `POL-17A/B/C`, preserving all cross-references.)*

---

## 3. Can Be Deferred

These items do **not** block Milestones 0–6 implementation (provided placeholders/extensible architecture are used), and can be deferred to **Milestone 7 (Pre-Launch Polish & Verification)** or **Post-V1**:

| Register ID | Source Ref | Item | Status | Target Timing | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **DEF-01** | PRD `TBD-12`, `DESIGN_SYSTEM.md` | Approved logo, official brand assets, color palette, typography, and public copy | Undecided | Deferrable to **Milestone 7** (required before public launch) | Milestones 0–6 use provisional calm institutional styling (`#176B52` placeholder) and structural copy without fabricated stats/testimonials. |
| **DEF-02** | PRD `TBD-11`, SRS App. C.1 | Performance acceptance thresholds and test conditions (dataset, concurrency, network, percentile) | Undecided | Deferrable to **Milestone 7** (performance acceptance) | Schema and indexes still target SRS 6.4 capacity baseline (10,000 members / 100,000 donations). |
| **DEF-03** | SRS Sec. 13 | Future-scope capabilities (mobile app, QR-code donations, volunteer/attendance tracking, multi-language UI, AI analytics, email/push expansion, extra payment providers) | Out of V1 Scope | Post-V1 unless separately approved | Excluded from Version 1 baseline. |

---

## 4. Requires Technical Validation

All technical validation items from `docs/DECISIONS_AND_OPEN_ITEMS.md`, `docs/NEON_DATABASE.md`, and the Conceptual Data Model Review:

| Validation ID | Technical Item | Target Milestone | Validation Criteria / Action |
| :--- | :--- | :--- | :--- |
| **TECH-01** | Supported **Next.js, TypeScript, Prisma, and Node.js** versions on Vercel runtime | **Validated in Milestone 0** *(verify Vercel target Node setting on deploy)* | Next.js `16.5.0`, Prisma `7.10.1`, TypeScript `~5.9.3`, and Node `>=20.9.0 <25.0.0` verified in Milestone 0 build/tests. |
| **TECH-02** | **Neon** pooled runtime driver/adapter (`DATABASE_URL`) and direct migration URL (`DATABASE_URL_UNPOOLED`) | **Pattern validated in Milestone 0; verify live branch in Milestone 1** | Confirm live Prisma 7 + `@prisma/adapter-neon` migrations and runtime pooling without session-level assumptions (`VERCEL_RUNTIME.md`, `NEON_DATABASE.md`). |
| **TECH-03** | Production cookie domain, `Secure`, `HttpOnly`, `SameSite`, single-origin origin checks, and **CSRF protection** strategy | **Before Milestone 2** | Validate Next.js Route Handler cookie/CSRF behavior across Vercel preview and custom production domains. |
| **TECH-04** | **Vercel-compatible durable job/queue provider** evaluation | **Before Milestone 5/6** | Evaluate Vercel compatibility, durable persistence, retry/backoff, idempotency/deduplication, concurrency, dead-letter handling, and cost. |
| **TECH-05** | **Vercel Cron** schedule constraints and serverless execution duration limits | **Before Milestone 6** | Verify `Asia/Dhaka` (`UTC+6` timezone) UTC cron mapping (25th/5th/15th) and chunked dispatch into durable jobs within Vercel limits. |
| **TECH-06** | **PDF generation** within Vercel function limits vs external renderer | **Before Milestone 5** (receipts) & **Milestone 7** (reports) | Benchmark lightweight/streaming PDF generation under serverless memory/timeout limits vs external/async rendering (`NFR-6-03` <10s). |
| **TECH-07** | **Private object storage** presigned upload/download pattern and signed URL TTL | **Before Milestone 5/6** | Validate direct-to-bucket presigned uploads (avoiding Vercel payload size limits) and short-lived authorized download URLs. |
| **TECH-08** | **Payment webhook signature verification** and idempotency mechanism per provider | **Before Milestone 5** | Verify server-side signature/verification API call outside open DB transactions + atomic idempotency key handling. |
| **TECH-09** | **Managed edge/serverless rate-limiting provider** vs Neon `RateLimitRecord` fallback | **Technical decision validated during Milestone 2 implementation** | Evaluate Vercel Firewall / managed Redis rate limiter to protect Neon pools from burst OTP/public-endpoint traffic; `rate_limit_records` is omitted from M1 Migration 02/10. |

---

## 5. Outstanding Specification Discrepancies (Preserved — Pending Owner Approval)
The following cross-document discrepancies track resolved policy decisions alongside remaining documentation gaps (noting that `PRD v1.1` and `SRS v2.1` `.docx` files remain unmodified):
1. **SRS Section 9.3 vs `FR-16-03` Receipt Cardinality *(Policy Resolved — 2026-12-06 via `POL-14A`; SRS DOCX Pending Update)*:** `POL-14A` is approved as `1..many` (max 1 `ACTIVE` per source, linear `replaces_receipt_id` chain) matching `FR-16-03`. `SRS v2.1` Section 9.3 still reads `1 to 0..1` because source `.docx` files were not modified. (`POL-14B` remains Undecided for Milestone 5.)
2. **SRS Section 9.2 Omission of `SystemSettingHistory`:** SRS 9.2 lists only `system_settings`, omitting an effective-dated history table required by `FR-18-06`, `FR-09-06`, and `BR-27` (modeled in Migration 03).
3. **`FR-11-09` vs `docs/BUSINESS_RULES.md` / `BR-56` Fresh OTP Requirement:** `BUSINESS_RULES.md` requires fresh OTP for negative-balance overrides (`BR-56` / `POL-10`), while `FR-11-09` omits mentioning fresh OTP.
4. **`POL-02` / `TBD-16` Traceability Omission:** Initial monthly contribution amount is absent from PRD v1.1 Section 9 (`TBD-01`–`TBD-15`) and SRS v2.1 Appendix C.1 (proposed `TBD-16`).
5. **`POL-07` Approval-Role Terminology Inconsistency *(Policy Resolved — 2026-12-06 via `POL-07`; DOCX Pending Update)*:** `POL-07` adopted the unified 3-role table (`Organization representative`, `Project owner`, `Technical lead`, all held by `Md Robi`). `PRD v1.1` Section 10 and `SRS v2.1` Approval Table still retain their unedited `.docx` text (`Project supervisor` / `Project lead` and blank sign-off cells) because source `.docx` files were not modified.
6. **Duplicate `NFR` Identifiers & Skipped `BR` Identifiers in SRS v2.1:** Subsections 6.1–6.7 each restart numbering at `NFR-6-01`, and Section 7 skips `BR-18`–`BR-21` (jumping from `BR-17` to `BR-22`).
