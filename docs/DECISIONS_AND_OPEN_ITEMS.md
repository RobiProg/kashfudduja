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
- **Non-production Neon setup & region (`POL-17A` — Non-Prod Architecture APPROVED, 2026-12-06; Non-Prod Verified):** Dedicated non-production Neon project (Singapore `aws-ap-southeast-1`; Vercel Functions in `sin1`), root branch as shared development/staging baseline with temporary branches for migration testing, separate production Neon project when production is approved, `DATABASE_URL` pooled runtime + `DATABASE_URL_UNPOOLED` direct migration connection. Non-production Migrations 01–11 are applied and verified via `prisma migrate status` and live database invariant tests (`TECH-02`); no production DB creation or migration is authorized.

## Resolved Milestone 2 decisions (2026-12-07)
Recorded as approved by **Md Robi** (`Organization Owner` & `Technical Lead`, `Approval date: 2026-12-07`) in [`docs/KWOMS_Milestone_2_Owner_Approval_Handoff.md`](./KWOMS_Milestone_2_Owner_Approval_Handoff.md) and [`docs/MILESTONE_2_APPROVAL_BRIEF.md`](./MILESTONE_2_APPROVAL_BRIEF.md):
- **OTP policy (`POL-08` — APPROVED, Option A, 2026-12-07):** 6-digit numeric string, 5m validity, 60s resend cooldown, max 3/15m per phone, 5 max attempts, keyed HMAC-SHA256 storage (rotation supported), phone + IP rate limiting, resend supersedes pending challenge, never log/return OTPs.
- **Session policy (`POL-09` — APPROVED, Option A, 2026-12-07):** Admin 30m idle / 12h absolute / max 1 active session (new login revokes prior); Member 24h idle / 7d absolute / max 3 concurrent; 32-byte CSPRNG opaque token stored as SHA-256 `token_hash`; `__Host-kwoms_session` (`HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/`, no `Domain`).
- **Sensitive-action authorization (`POL-10` — APPROVED, A1 + B2 + C1, 2026-12-07):** 14-item sensitive-action catalogue; **action-bound, single-use** fresh OTP verified within preceding 10m; **fresh OTP required for negative-balance overrides** alongside committee approval ref/date, reason, and evidence (resolving `FR-11-09` vs `BR-56`).
- **Initial admin, handover & recovery (`POL-11` — PARTIALLY APPROVED, A1 + B1 + C1, 2026-12-07):** **Md Robi** confirmed as initial active administrator (env-secret bootstrap, idempotent); atomic standard handover approved. **Two independent emergency recovery custodian identities & confirmations remain pending/gated** (do not activate emergency recovery yet).
- **SMS provider approach (`POL-12` — APPROVED for M2 Scope, C1, 2026-12-07):** Provider-independent `SmsProvider` abstraction + `development`/`test`-only sandbox + approved OTP templates. **Live SMS vendor and sender ID remain deferred.**
- **Cookies, CSRF & origins (`TECH-03` — APPROVED, Option A, 2026-12-07):** Host-only `__Host-kwoms_session`, exact server-configured `Origin` allowlist, session-bound signed double-submit/synchronizer CSRF token, separate localhost/preview/prod configs, no wildcard credentialed CORS.
- **Rate limiting (`TECH-09` — APPROVED, Option B, 2026-12-07):** Neon-backed `RateLimitRecord` (`rate_limit_records` via reviewed M2 migration) with atomic DB increments + complementary edge-level IP protection; no in-memory-only production limiter.

## Resolved Milestones 3–7 policy & engineering decisions (2026-12-13)
Recorded as approved by **Md Robi** (`Organization Owner` & `Technical Lead`, `Approval date: 2026-12-13`) in [`docs/DECISION_REGISTER.md`](./DECISION_REGISTER.md):
- **Expense anti-splitting (`POL-06` — APPROVED, 2026-12-13):** 7-day `Asia/Dhaka` (`UTC+6`) fund-level sum across `OPERATIONAL` + `OTHER` (general + campaign-linked, excluding committee-approved, `CANCELLED`, failed, and ledger-reversed expenses), evaluated across all 7-day windows containing `expense_date`, serialized via `FOR UPDATE` on `funds` at create and confirm, escalating > BDT 5,000 to committee approval + `POL-05` evidence + `EXPENSE_COMMITTEE_CONFIRM` fresh OTP.
- **Opening balance & ledger adjustment evidence (`AUD-01` / `C-06` — APPROVED, 2026-12-13):** Mandatory `note`/`reason` always; mandatory `evidence_file_id` for live `OpeningBalance` and standalone non-reversal `LedgerAdjustment` once storage (`POL-17B`) is active (optional on linked reversals); `POL-05` unchanged.
- **Contributions config & credit precedence (`POL-01`, `POL-02`, `AUD-02` — APPROVED, 2026-12-13):** Initial designated fund is `Regular Fund`; exact initial BDT rate is configured in Admin Settings (`FR-18-01`) before generating first M4 obligations; explicitly targeted future `ContributionPayment` amounts remain strictly reserved in `ContributionCredit` + `ContributionCreditTarget` (Option 1), with only untargeted excess going to earliest unpaid obligations.
- **Gateway fees & Zakat absorption (`POL-03A/B/C` — APPROVED, 2026-12-13):** Record gateway fees for both verified online donations and online contributions (`POL-03A`); exempt contractual settlement `GATEWAY_FEE` > BDT 5,000 from committee pre-approval after patching `C-01` override CHECK (`POL-03B`); `Regular Fund` absorbs gateway fees on Zakat donations (`POL-03C`).
- **Receipts, donor access & uploads (`POL-14B`, `POL-15`, `POL-16`, `TECH-07` — APPROVED, 2026-12-13):** Receipt numbering `KWOMS-YYYY-NNNNNN` + `SUPERSEDED`/`CANCELLED` wording; donor receipt access via expiring signed link + SMS OTP (no email in V1); allow PDF/JPEG/PNG/WEBP up to 5 MB for proofs/docs/images and MP4/WEBM up to 25 MB for gallery video (MIME + magic-byte validated) with direct-to-bucket presigned PUT and 60–300s authorized GET URLs.
- **Handover nominee prerequisite (`C-15` — APPROVED, 2026-12-13):** Incoming admin nominee must be an existing `ACTIVE` `MEMBER` signing into their own session and verifying `ADMIN_HANDOVER` OTP bound to `handover_record.id`.
- **Engineering rules & M7 deferrals (`TECH-05`–`TECH-09`, `DEF-02`, `POL-07` — 2026-12-13):** Confirmed `Asia/Dhaka` Cron-to-durable-job mapping (`TECH-05`), outside-tx webhook verification + idempotency (`TECH-08`), `src/proxy.ts` + Vercel Firewall + rate-limit cleanup (`TECH-09`), M5 PDF benchmark (`TECH-06`), preview/prod domain verify on deploy (`TECH-03`), and M7 deferral of `DEF-02` & final `POL-07` sign-off.

## Remaining external operational & M7 personal/brand items
Only items requiring real human identities, official brand assets, or external vendor accounts/credentials remain pending:
- Two independent emergency recovery custodian identities and confirmations (`POL-11` / `TBD-13` — blocks emergency recovery activation & M7).
- Live SMS vendor selection, BTRC sender ID, and credentials (`POL-12` / `TBD-08` — blocks live preview/prod OTP & M6 SMS reminders).
- Payment provider onboarding, credentials, and webhook contract (`POL-13` / `TBD-09` & `TECH-08` — blocks M5 live online payments).
- Private S3-compatible object-storage vendor, private bucket, and IAM credentials (`POL-17B` / `TBD-15` — blocks M5/M6 uploads & live M3 committee evidence upload).
- Vercel-compatible durable job/queue provider evaluation and provisioning (`POL-17C` / `TECH-04` — blocks M5/M6 async jobs & reminders).
- Production Neon project, domain/DNS, and Vercel production environment/WAF (`POL-17A` — blocks M7 production launch).
- Non-financial PII & committee evidence retention policy (`POL-18` / `TBD-06`, `TBD-14` — blocks M7 compliance).
- Backup retention, RPO, and RTO targets (`POL-19` / `TBD-07` — blocks M7 `AC-21` restore verification).
- Official logo, brand assets, color palette, typography, and public copy (`DEF-01` / `TBD-12` — blocks M7 public launch).
- Performance test conditions (`DEF-02` / `TBD-11` — deferred to M7) and final unconditional PRD/SRS sign-off (`POL-07` — deferred to M7).

## Technical implementation decisions validated / pending
- `TECH-01`: **Validated in M0** (Next.js `16.5.0`, Prisma `7.10.1`, TypeScript `~5.9.3`, Node `>=20.9 <25`).
- `TECH-02`: **Verified in M1/M2** (Neon pooled `DATABASE_URL` + direct `DATABASE_URL_UNPOOLED`, Migrations 01–11).
- `TECH-03`: **Approved (`2026-12-07`, Option A)** — verify on Vercel preview/prod domains on deploy.
- `TECH-04`: Durable job provider evaluation (pending external vendor selection with `POL-17C` before M5/M6).
- `TECH-05`: **Approved (`2026-12-13`)** — `Asia/Dhaka` (`UTC+6`) Cron schedule constraints & chunked job dispatch (verify in M6).
- `TECH-06`: **Deferred (`2026-12-13`)** — PDF generation benchmark under Vercel limits vs external/async renderer (before M5/M7).
- `TECH-07`: **Approved (`2026-12-13`)** — Direct-to-bucket presigned PUT & 60–300s authorized GET URLs (implement with `POL-17B`).
- `TECH-08`: **Approved (`2026-12-13`)** — Webhook signature verification outside DB tx + atomic `IdempotencyRecord` (implement with `POL-13` in M5).
- `TECH-09`: **Approved (`2026-12-07`, Option B; edge follow-up `2026-12-13`)** — Neon `RateLimitRecord` + `src/proxy.ts` coarse IP protection + Vercel Firewall + rate-limit cleanup.

## Governance
When a policy is ambiguous, stop and ask. Do not silently pick a convenient technical interpretation for financial or security behavior.

For milestone blocking classifications (`Blocks Milestone 0`, `Blocks a later milestone`, `Can be deferred`, `Requires technical validation`) and cross-referenced `TBD-01`–`TBD-15` tracking, see `docs/DECISION_REGISTER.md`. For the Milestone 1 decision brief (`POL-01`, `POL-02`, `POL-05`, `POL-07`, `POL-17A`) and granular blocker reassessment, see `docs/MILESTONE_1_APPROVAL_BRIEF.md`. For the signed pre-schema approval record (`POL-04`, `POL-07`, `POL-14A`), see `docs/KWOMS_PRE_SCHEMA_APPROVAL_PACKAGE_ALL_THREE_APPROVED.md`.
