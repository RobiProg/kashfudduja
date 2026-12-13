# KWOMS Milestone 1 Organizational Approval Brief

**Status:** Milestone 1 Non-Production Schema, Migrations 01–10, & Live Neon Verification Complete (`2026-12-06` / `2026-12-07`); `POL-01`/`POL-02` Unseeded (Deferred to M4)  
**Scope:** Aligns Milestone 1 owner approvals and technical migration boundaries (`POL-01`, `POL-02`, `POL-03A/B/C`, `POL-04`, `POL-05`, `POL-07`, `POL-14A/B`, `POL-15`, `POL-17A`, `TECH-09`) following acceptance of Milestone 0, the Conceptual Data Model Review, the Dependency Reconciliation, the Pre-Schema Approval Package (`docs/KWOMS_PRE_SCHEMA_APPROVAL_PACKAGE_ALL_THREE_APPROVED.md`), owner decisions (`2026-12-06`) on Stage 1B.2, `POL-05`, `POL-17A`, and `POL-01`/`POL-02`, and live non-production Neon migration + invariant verification (`TECH-02`).  
**Governance rule:** **`POL-04`**, **`POL-05`** (mandatory evidence files for refunds and committee-approved expenses), **`POL-07`** (`APPROVED — Conditional M1 Baseline`), **`POL-14A`**, and **`POL-17A`** (non-prod Neon architecture) were approved on **`2026-12-06`** by **Md Robi** (`Role: Admin`; and for `POL-07`, fulfilling `Organization representative`, `Project owner`, and `Technical lead`). All other recommendations and proposals below (`POL-01`, `POL-02`, `POL-03A/B/C`, `POL-14B`, `POL-15`) remain **`[PROPOSED — Pending Owner Approval]`**. Migrations 01–10 are applied and verified against the non-production Neon database in `.env.local`; no production DB creation/migration is authorized, and `POL-01` and `POL-02` remain unapproved and unseeded.

**Authoritative sources reviewed:**
- `docs/KWOMS_PRE_SCHEMA_APPROVAL_PACKAGE_ALL_THREE_APPROVED.md`
- `docs/DECISION_REGISTER.md`
- `docs/DECISIONS_AND_OPEN_ITEMS.md`
- `source_documents/KWOMS_Project_Brief_PRD_v1.1_Nextjs_Vercel.docx`
- `source_documents/KWOMS_SRS_v2.1_Nextjs_Vercel.docx`
- Approved Conceptual Data Model Review & Dependency Reconciliation

---

## 1. Accepted Technical Boundaries & Reassessed Milestone 1 Blockers

### Accepted Schema & Migration Boundaries (Implementation Structure)
1. **Minimum Pre-Schema Approvals, `POL-05`, & `POL-17A` Non-Prod Architecture (Approved `2026-12-06` & Verified):** `Md Robi` approved Stage 1B.2 (`42` models, `34` enums), **`POL-05`** (mandatory committee approval evidence files on all refunds and all committee-approved expenses incl. beneficiary assistance; routine admin expenses `<= BDT 5,000` exempt), and **`POL-17A`** non-production Neon architecture (dedicated non-prod project, Singapore `ap-southeast-1` + Vercel `sin1`, root branch dev/staging baseline + temp migration test branches, separate prod project later). Migrations 01–10 are applied and verified against the dedicated non-production Neon database (`neondb`) with live invariant tests (`tests/db-invariants.integration.test.ts`); seed/M4 items (`POL-01`, `POL-02`) remain unseeded/undecided.
2. **2-Source Mutually Exclusive Gateway-Fee Structure (`expenses`):** Retaining both nullable `source_donation_id` and `source_contribution_payment_id` FKs with XOR `CHECK` and partial unique indexes in Migration 07/10 is an accepted M1 technical schema decision, not approval of `POL-03A` business policy. **`POL-03A`**, **`POL-03B`**, and **`POL-03C`** all remain unresolved and safely deferred to **Milestone 5**. The general BDT 5,000 expense approval rule (`FR-11-04`) remains distinct from `POL-03B` (enforced in Migration 10 on `OPERATIONAL`, `BENEFICIARY_ASSISTANCE`, and `OTHER` expenses), and beneficiary assistance retains its existing mandatory committee approval policy (`FR-11-06`, `FR-13-04`).
3. **`POL-04` Migration 07/08 Separation:** `Migration 07` creates `expenses` with zero references to `assistance_records`; `Migration 08` creates `assistance_records` and installs the `expense_id` FK $\rightarrow$ `expenses(id) ON DELETE RESTRICT`; `Migration 10` attaches the cross-table `BENEFICIARY_ASSISTANCE` category trigger.
4. **Deferred Operational Entities & Enum/Migration Hygiene:**
   - **Included in Milestone 1:** `SystemSettingHistory` (M03), `ContributionCreditTarget` (M05), `IdempotencyRecord` (M06).
   - **Deferred to Milestone 5 / Milestone 5–6:** `DonorAccessToken` (M5, `POL-15`), `PaymentWebhookEvent` (M5, `POL-13`), `DurableJob` (M5/M6, `POL-17C`), and `RateLimitRecord` omitted under `TECH-09` unless M2 selects Neon fallback.
   - **Zero orphaned objects in M1:** `DurableJobStatus` (and any M5/M6-only enums) are excluded from Migration 01; all indexes, `CHECK`s, FKs, and triggers for deferred tables are excluded from Migrations 06, 09, and 10 and placed in the M5/M6 migrations that create those tables.

### Granular Dependency Classification Across Milestone 1 Items

| ID | Topic | Classification | Dependency & Consequence |
| :--- | :--- | :--- | :--- |
| **`POL-04`** | Assistance-to-expense 1:1 linkage | **Approved (`2026-12-06`, Md Robi, Admin)** — Satisfied for M1 schema & **Migrations 07/08/10** | Determines `assistance_records.expense_id` FK (`M08 -> M07`) and `ledger_transactions` source columns. |
| **`POL-07`** | Formal PRD v1.1 & SRS v2.1 sign-off | **Approved — Conditional M1 Baseline (`2026-12-06`, Md Robi, Admin / all 3 roles)**; **Blocks M7** (production) | Unblocks M1 non-production schema/migrations only while keeping Milestone 2–7 `TBD`s and production release gated. |
| **`POL-14A`** | `1..many` receipt history & max 1 `ACTIVE` constraint | **Approved (`2026-12-06`, Md Robi, Admin)** — Satisfied for M1 schema & **Migration 06 / 10** | Reconciles `FR-16-03` against SRS 9.3 (`SRS DOCX` remains unmodified at `1 to 0..1`) and governs `receipts` self-FK + partial unique indexes. `POL-14B` stays **Undecided** (M5). |
| **`POL-05`** | Committee approval evidence nullability (`TBD-14`) | **Approved (`2026-12-06`, Md Robi, Admin)** — Satisfied for **Migrations 06 / 07 / 10** | Mandatory evidence file on all `refunds` (`NOT NULL` in M06) and all committee-approved `expenses` incl. `BENEFICIARY_ASSISTANCE` (`CHECK` in M10); routine expenses `<= BDT 5,000` exempt. |
| **`POL-17A`** | Neon project, env isolation, region & non-prod branch (`TBD-15`) | **Approved — Non-Prod Architecture (`2026-12-06`, Md Robi, Admin)**; **Non-prod verified**; **Blocks M7** (prod DB/DNS) | Dedicated non-prod Neon project (Singapore `aws-ap-southeast-1`) provisioned in `.env.local` with Migrations 01–10 applied and verified; separate prod project remains gated until M7. |
| **`POL-01`** | Initial designated permanent fund (`TBD-01`) | **Safely deferrable to M1 seed / Milestone 4** | Does not block Migrations 01–10 DDL; needed before baseline `SystemSettingHistory` seed or M4 verified contributions. |
| **`POL-02`** | Initial monthly contribution amount (BDT) | **Safely deferrable to M1 seed / Milestone 4** | Does not block Migrations 01–10 DDL; needed before baseline rate seed or M4 live obligations. |
| **`POL-03A` / `B` / `C`** | Gateway-fee source policy (`03A`), > BDT 5,000 fee threshold (`03B`), Zakat fee fund (`03C`) | **Safely deferrable to Milestone 5** | 2-source mutually exclusive schema structure on `expenses` is already in M07/M10; all three business policies resolve in M5 before online payments go live. |
| **`POL-14B`** | Receipt format (`KWOMS-YYYY-NNNNNN`) & reissue wording (`TBD-10`) | **Safely deferrable to Milestone 5** | Migration 06 uses `receipt_number TEXT UNIQUE` + DB sequence; formatting/wording applies in M5. |
| **`POL-15`** | Donor receipt access channel (SMS OTP/link vs email) | **Safely deferrable to Milestone 5** | `donor_access_tokens` is deferred to M5 alongside donor lookup endpoints. |
| **`TECH-09`** | Managed edge/serverless rate limiter vs Neon `RateLimitRecord` | **Technical decision validated during M2 implementation** | Zero impact on M1; `rate_limit_records` is omitted from M02/M10. |

### Exact Migration 06–10 & Deferred Migration Boundaries

| Migration | Exact Contents | Dependencies | Required Owner Decisions | Milestone |
| :--- | :--- | :--- | :--- | :--- |
| **Migration 01–05** | Core active enums (excl. `DurableJobStatus`/M5 enums), `users`, `otp_challenges`, `auth_sessions`, `admin_handover_records`, `files`, `audit_logs`, `system_settings`, `system_setting_history`, `funds`, `campaigns`, `campaign_media`, `opening_balances`, `membership_applications`, `members`, `contribution_obligations`, `contribution_payments`, `contribution_payment_targets`, `contribution_allocations`, `contribution_credits`, `contribution_credit_targets`, `contribution_credit_allocations`. | Sequential 01 $\rightarrow$ 05. | **`POL-07`**, **`POL-17A`**. | **Milestone 1** |
| **Migration 06** | `donors`, `donations`, `payment_attempts`, `idempotency_records`, `refunds`, `receipts` (+ sequence). *(No `donor_access_tokens` or `payment_webhook_events`.)* | Migrations 01–05. | **`POL-07`**, **`POL-17A`**, **`POL-14A`**, **`POL-05`** *(if `refunds` file nullability in DDL)*. | **Milestone 1** |
| **Migration 07** | `expenses` (2-source nullable `source_donation_id` / `source_contribution_payment_id`), `fund_transfers`, `ledger_adjustments`, `ledger_transactions` (6 typed source FKs + 6 `UNIQUE`s), `ledger_entries`, `reconciliations`. *(Zero references to `assistance_records`.)* | Migrations 01–06. | **`POL-07`**, **`POL-17A`**, **`POL-04`**, **`POL-05`** *(if `expenses` file nullability in DDL)*. | **Milestone 1** |
| **Migration 08** | `beneficiaries`, `assistance_records` (**installs `expense_id` `UNIQUE NOT NULL` FK $\rightarrow$ `expenses(id)`**), `beneficiary_documents`, `beneficiary_media`. | Migrations 01–03, 07. | **`POL-07`**, **`POL-17A`**, **`POL-04`**. | **Milestone 1** |
| **Migration 09** | `activities`, `activity_media`, `announcements`, `notifications`, `notification_deliveries`. *(No `durable_jobs`.)* | Migrations 01–05. | **`POL-07`**, **`POL-17A`**. | **Milestone 1** |
| **Migration 10** | Partial unique indexes, `CHECK`s, triggers, and `DEFERRABLE` triggers **strictly on M01–M09 tables** (incl. `assistance_records` category trigger, `expenses` gateway-fee XOR & partial indexes; general BDT 5,000 `CHECK` excl. M5 `GATEWAY_FEE` threshold rule). | Migrations 01–09. | **`POL-07`**, **`POL-17A`**, **`POL-04`**, **`POL-14A`**, **`POL-05`**. | **Milestone 1** |
| **M5 Migration(s)** | `payment_webhook_events`, `donor_access_tokens` (+ their enums, indexes, FKs, `CHECK`s) + optional `POL-03B` `GATEWAY_FEE` > BDT 5,000 constraint. | Migrations 01, 06, 07, 10. | **`POL-13`**, **`POL-15`**, **`POL-03B`**. | **Milestone 5** |
| **M5/M6 Migration** | `durable_jobs` + `DurableJobStatus` enum + `uq_durable_jobs_dedupe_guard` + `chk_durable_jobs_*` + terminal trigger. | — | **`POL-17C`** (and `TECH-04`). | **Milestone 5/6** |

---

## 2. Decision `POL-01`: Initial Designated Permanent Fund (`TBD-01`)

- **Exact Question Requiring Approval:**  
  Which permanent fund (`Regular Fund`, a newly created non-Zakat permanent fund dedicated to member contributions, or another eligible fund) shall be configured as the initial designated permanent fund receiving monthly member contributions?
- **Why Necessary:** `FR-05-18` and `FR-09-05` route verified contribution income to a configured permanent fund effective at payment time, snapshotted on every `ContributionPayment` and `LedgerEntry` (`FR-09-07`, `AC-20`).
- **Options Supported by Existing Documentation:**
  1. **Option A — `Regular Fund` (`FR-09-01`, `BR-05`):** Exists from Day 1; non-Zakat (`is_zakat = false`), eligible for general operations and inter-fund transfers (`BR-44`); `LedgerTransaction.tx_type = 'CONTRIBUTION'` separates dues from donations in reports. *Con:* shares pool with general non-Zakat donations.
  2. **Option B — New Dedicated Non-Zakat Permanent Fund (`FR-09-02`, `BR-05`):** Isolates member contributions into a separate balance. *Con:* requires periodic `FundTransfer` to move cash to `Regular Fund`.
  3. **Option C (Restricted) — `Zakat Fund`:** Permanently locks member dues under Zakat spending and no-transfer restrictions (`BR-44`, `STRICT_CONSTRAINTS.md` #8). Not appropriate unless mandated by religious/committee governance.
- **Dependencies Between `POL-01` and `POL-02`:** `POL-01` (fund) and `POL-02` (rate) jointly govern contribution cash flow. Both are prospective (`FR-09-06`, `FR-05-10`): historical obligations retain their `POL-02` snapshot (`AC-05`), and historical ledger entries retain their `POL-01` fund (`AC-20`). Advance multi-month payments (`FR-05-09`) credit `POL-01`'s active fund immediately upon verification while holding surplus in `ContributionCredit`.
- **Recommendation `[PROPOSED — Pending Owner Approval]`:** `Regular Fund` (Option A), changeable prospectively later via `FR-09-05`.
- **Approver:** **Organizational Owner / Executive Committee**.
- **Work Blocked:** Initial `SystemSettingHistory` seed (if seeded) and Milestone 4 verified contribution posting.

---

## 3. Decision `POL-02`: Initial Monthly Contribution Amount (BDT) & Traceability

- **Exact Question Requiring Approval:**  
  What exact initial monthly contribution amount (BDT, `NUMERIC(14,2) > 0`) applies to every active member at launch—or should Milestone 1 leave initial rate configuration unseeded for administrator setup (`FR-18-01`) prior to Milestone 4?
- **Why Necessary:** `FR-05-01`, `FR-05-02`, `BR-01`, and `BR-29` require every `ACTIVE` member to owe the full configured monthly rate starting in the approval calendar month with no proration or waivers. No BDT amount is approved or assumed.
- **Options & Operational Consequences:**
  1. **Option A — Owner/Committee sets exact initial BDT rate before launch:** Higher rates increase unpaid/partial obligations (`FR-05-04`, `FR-05-12`) and reminder load (`FR-05-15`) since penalties/waivers/auto-suspension are prohibited (`FR-05-11`, `BR-23`). Very small rates paid online raise gateway fee overhead (`FR-12-05`) unless members pay multiple months in advance.
  2. **Option B — Defer rate seeding in Milestone 1 and require admin configuration (`FR-18-01`) before approving first members:** Keeps Milestone 1 free of hardcoded/guessed BDT figures (`STRICT_CONSTRAINTS.md` #15), while blocking Milestone 4 live obligation creation until configured.
- **Recommendation `[PROPOSED — Pending Owner Approval]`:** Do not seed any guessed BDT amount in Milestone 1; obtain the owner-approved BDT figure prior to Milestone 4 obligation generation.
- **Approver:** **Organizational Owner / Executive Committee**.
- **Work Blocked:** Initial rate seed and Milestone 4 obligation generation (`FR-05-01`, `FR-05-03`).

### `POL-02` Traceability Gap & Proposed PRD / SRS Edits *(Not Yet Applied to DOCX Files)*
- **Gap Found:** `POL-02` is tracked in `docs/DECISIONS_AND_OPEN_ITEMS.md` and `docs/DECISION_REGISTER.md`, but missing from PRD v1.1 Section 9 (`TBD-01`–`TBD-15`) and SRS v2.1 Appendix C.1.
- **Proposed Edits (Pending Sign-Off):**
  - **PRD v1.1 Section 9:** Append **`TBD-16` (`POL-02`)** after `TBD-15`: *"Initial monthly contribution amount (BDT) for active members (prospective changes via admin settings per SRS FR-18-01)."*
  - **SRS v2.1 Appendix C.1:** Label Row 1 `Designated contribution fund (POL-01 / TBD-01)` and insert Row 2: `Initial monthly contribution amount (POL-02 / TBD-16) | Admin-configurable (FR-18-01); initial BDT rate must be confirmed by the organization before first obligation generation (FR-05-01).`

---

## 4. Decision `POL-07`: Formal Approval of PRD v1.1 & SRS v2.1 and Role Harmonization *(Approved Conditional M1 Baseline — 2026-12-06)*

- **Exact Question Requiring Approval:**  
  Do the organizational signers formally approve **PRD v1.1** and **SRS v2.1** as the baseline specification (with Milestone 2–7 `TBD`s explicitly deferred per `docs/DECISION_REGISTER.md`) and adopt a harmonized 3-role approval table?
- **Approval Outcome (`2026-12-06`):** **Approved (Conditional M1 Baseline)** by **Md Robi** (`Role: Admin`), explicitly confirming that he fulfills all three unified roles (`Organization representative`, `Project owner`, and `Technical lead`). Authorizes Milestone 1 non-production schema and migration baseline only while keeping Milestone 2–7 `TBD`s and production release gated. *(Source `.docx` files remain unmodified under documentation-only synchronization scope.)*

### Role Terminology Reconciliation *(PRD v1.1 vs SRS v2.1 — Approved in Decision Records; DOCX Edit Pending)*
- **Previous mismatch:** PRD v1.1 Section 10 listed **`Project owner`**, **`Organization representative`**, **`Technical lead`**. SRS v2.1 Approval table listed **`Organization representative`**, **`Project supervisor`**, **`Project lead`**.
- **Adopted Unified Approval Roles (`APPROVED — 2026-12-06`):**
  1. **`Organization representative`** — **Md Robi**
  2. **`Project owner`** — **Md Robi**
  3. **`Technical lead`** — **Md Robi**
  *(Optional `Project supervisor (if distinct)`: N/A — same person fulfills `Project owner` role.)*
- **Proposed DOCX Edits *(Not Yet Applied — Source Documents Unmodified)*:** Order PRD v1.1 Section 10 and SRS v2.1 Approval tables consistently as `Organization representative`, `Project owner`, `Technical lead` and record the `2026-12-06` sign-off in a separate source-document update.

### Formal PRD v1.1 & SRS v2.1 Conditional M1 Approval Checklist *(Confirmed 2026-12-06)*
- [x] **Architecture Baseline:** Single Next.js App Router + TypeScript modular monolith, `/api/v1` Route Handlers, server-only domain modules, Neon PostgreSQL + Prisma, Vercel deployment (no Express, no VPS, no persistent worker).
- [x] **Governance & Scope:** Single organization-specific deployment; 1 active admin in V1; external committee decisions recorded with reference/date.
- [x] **Financial & Ledger Integrity:** Exact `NUMERIC(14,2)`, unified ledger (`Balance = Opening + Credits - Debits`), append-only history corrected by reversals/adjustments, server-side payment verification, gross donations + separate gateway fee expenses.
- [x] **Membership, Zakat & Privacy:** Approval-month obligation start (no proration), partial/advance payments, advance credit (not donation income), 25th/5th/15th `Asia/Dhaka` reminders; Zakat restricted to Zakat Fund/campaigns with zero Zakat transfers; BDT 5,000 expense threshold + anti-splitting; negative balance blocked by default; beneficiary records/docs strictly admin-only; private storage + signed URLs; immutable admin-only audit logs.
- [x] **Intentionally Deferred Policies (Do NOT Block M1 Conditional Sign-Off):** `POL-01` & `POL-02` (M1 seed / M4), `POL-03A/B/C` (M5), `POL-06` (M3), `POL-08`–`POL-12` (M2), `POL-13` & `POL-14B` & `POL-15` & `POL-16` (M5–M6), `POL-17B` & `POL-17C` (M5–M6), `POL-18` & `POL-19` (M7), `DEF-01`–`DEF-03` (M7 / Post-V1).

- **Approvers:** **`Organization representative`**, **`Project owner`**, **`Technical lead`** (all fulfilled by **Md Robi**).
- **Status:** **Approved (Conditional M1 Baseline — 2026-12-06)** authorizing Milestone 1 non-production schema/migrations while keeping Milestone 2–7 `TBD`s and production release gated.

---

## 5. Decision `POL-17A`: Neon Project, Environment Isolation, Region & Branch Strategy

*(Split from `POL-17` into **`POL-17A`** Neon/region/DNS, **`POL-17B`** private object-storage vendor, and **`POL-17C`** durable job/queue provider.)*

- **Exact Question Requiring Approval:**  
  Which Neon project isolation model, verified co-located Vercel + Neon AWS region, `development`/`staging`/`production` branch strategy, and credential ownership are approved?
- **Technical Choices Requiring Confirmation *(No Region Selected or Provisioned Here)*:**
  1. **Neon Project & Environment Separation:**
     - *Option A:* Single Neon project with `production`, `staging`/`preview`, and `development` branches and separate per-branch DB roles/passwords.
     - *Option B:* Separate locked-down `production` Neon project and `non-production` (`dev`/`staging`) Neon project for hard IAM, billing, and blast-radius isolation.
  2. **Hosting Region & Database Region Compatibility (Verified Official Docs):**
     - **Important clarification:** **`Asia/Dhaka` (`UTC+6`) is a timezone for reminder scheduling (`FR-15-06`, `VERCEL_RUNTIME.md`), NOT a cloud hosting region.** Neither Vercel nor Neon offers a Bangladesh / `Asia/Dhaka` hosting region.
     - **Verified Neon Supported AWS Regions** *(official Neon docs; Neon Azure regions deprecated April 7, 2026; org availability can be confirmed dynamically via `GET https://console.neon.tech/api/v2/regions`)*:
       - `aws-ap-southeast-1` (Singapore), `aws-ap-southeast-2` (Sydney), `aws-us-east-1` (N. Virginia), `aws-us-east-2` (Ohio), `aws-us-west-2` (Oregon), `aws-eu-central-1` (Frankfurt), `aws-eu-west-2` (London), `aws-sa-east-1` (São Paulo).
     - **Verified Vercel Compute Regions (overlapping co-located pairs with Neon AWS regions):**
       - `sin1` (`ap-southeast-1`, Singapore) $\leftrightarrow$ `aws-ap-southeast-1`
       - `syd1` (`ap-southeast-2`, Sydney) $\leftrightarrow$ `aws-ap-southeast-2`
       - `iad1` (`us-east-1`, Washington, D.C.) $\leftrightarrow$ `aws-us-east-1`
       - `cle1` (`us-east-2`, Cleveland) $\leftrightarrow$ `aws-us-east-2`
       - `pdx1` (`us-west-2`, Portland) $\leftrightarrow$ `aws-us-west-2`
       - `fra1` (`eu-central-1`, Frankfurt) $\leftrightarrow$ `aws-eu-central-1`
       - `lhr1` (`eu-west-2`, London) $\leftrightarrow$ `aws-eu-west-2`
       - `gru1` (`sa-east-1`, São Paulo) $\leftrightarrow$ `aws-sa-east-1`
     - *Critical compatibility note:* Vercel also offers Mumbai (`bom1` / `ap-south-1`) and other regions (`hkg1`, `hnd1`, `icn1`, `kix1`, `sfo1`, `dub1`, `cdg1`, `arn1`, `cpt1`, `yul1`) that **do not have a matching Neon region** in Neon's AWS list. Selecting a non-matching Vercel region introduces cross-region database hop latency. Exact account/plan region eligibility must be verified against the organization's actual Vercel and Neon accounts before provisioning.
  3. **Development / Staging Branch Strategy:** Protected `production` branch (no `prisma db push`, no dev tooling access); `staging`/`preview` branch for Vercel Previews and migration dry-runs; `development` branch for Milestone 1–6 testing.
  4. **Pooled Runtime & Unpooled Migration Connections:** `DATABASE_URL` (Neon `-pooler`, transaction-mode PgBouncer) for Next.js runtime via `@prisma/adapter-neon`; `DATABASE_URL_UNPOOLED` (direct) strictly for Prisma CLI migrations and reviewed SQL DDL (`docs/NEON_DATABASE.md`).
- **Recommendation `[PROPOSED — Pending Owner Approval]`:** Co-locate Vercel and Neon in the **exact same verified matching region** closest to Bangladesh users (evaluating `sin1` + `aws-ap-southeast-1` subject to account/plan & data-residency verification), isolate non-prod from prod (Option B preferred for financial isolation, or Option A with strict role separation), and provision only the non-production branch first for Milestone 1.
- **Approvers:** **Technical Administrator** + **Organizational Owner**.
- **Status:** Non-production Neon Migrations 01–10 executed and verified (`TECH-02`); production DB remains gated until Milestone 7.

---

## 6. Outstanding Specification Discrepancies (Policy & DOCX Alignment Status)

1. **SRS Section 9.3 vs `FR-16-03` Receipt Cardinality *(Policy Resolved — 2026-12-06 via `POL-14A`; SRS DOCX Unmodified)*:** `POL-14A` approved as `1..many` (max 1 `ACTIVE` per source, linear `replaces_receipt_id` chain) matching `FR-16-03`. `SRS v2.1` Section 9.3 `.docx` still reads `1 to 0..1` because source `.docx` files remain unmodified (`POL-14B` format/reissue wording remains Undecided for M5).
2. **SRS Section 9.2 Omission of `SystemSettingHistory`:** SRS 9.2 omits an effective-dated settings history table required by `FR-18-06`, `FR-09-06`, and `BR-27`.
3. **`FR-11-09` vs `docs/BUSINESS_RULES.md` / `BR-56` Fresh OTP Requirement *(Subsequently Resolved `2026-12-07` via `POL-10`)*:** `BUSINESS_RULES.md` mandates fresh OTP for negative-balance overrides, while `FR-11-09` omits mentioning fresh OTP (was open during M1; resolved `2026-12-07` in favor of mandatory fresh OTP under `POL-10`).
4. **`POL-02` / `TBD-16` Traceability Omission:** Initial monthly contribution amount is absent from PRD v1.1 Section 9 (`TBD-01`–`TBD-15`) and SRS v2.1 Appendix C.1.
5. **`POL-07` Approval-Role Terminology Inconsistency *(Policy Resolved — 2026-12-06 via `POL-07`; DOCX Unmodified)*:** `POL-07` adopted the harmonized 3-role structure (`Organization representative`, `Project owner`, `Technical lead` — all held by `Md Robi`). Source `.docx` files (`PRD v1.1` and `SRS v2.1`) remain unmodified until a separate source-document update.
6. **Duplicate `NFR` Identifiers & Skipped `BR` Identifiers in SRS v2.1:** Section 6 restarts `NFR-6-01` in subsections 6.1–6.7; Section 7 skips `BR-18`–`BR-21`.

---

## 7. Formal Approval Record (Pre-Schema, Migration & Non-Prod Neon Gates Complete 2026-12-06/07; M4 Seed Gates Pending)

> **Pre-Schema Sign-Off Forms:** For full decision statements, implications, and individual sign-off blocks for the three minimum pre-schema gates (**`POL-04`**, **`POL-07`**, **`POL-14A`**), see [`docs/KWOMS_PRE_SCHEMA_APPROVAL_PACKAGE_ALL_THREE_APPROVED.md`](./KWOMS_PRE_SCHEMA_APPROVAL_PACKAGE_ALL_THREE_APPROVED.md).

| Gate | Decision ID | Decision Summary (Exact Scope Required for That Gate) | Approved Decision / Value | Approver Name & Role | Approval Date | Rationale / Conditions |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Before Initial Schema (`schema.prisma`)** | **`POL-04`** | `AssistanceRecord` 1:1 `Expense` linkage (`ASSISTANCE` debit) | **APPROVED** — `1:1` `AssistanceRecord -> Expense` (`BENEFICIARY_ASSISTANCE`, single `ASSISTANCE` ledger debit) | **Md Robi** (`Admin`) | **2026-12-06** | Approved as proposed. Each AssistanceRecord must have exactly one associated Expense, categorized as BENEFICIARY_ASSISTANCE. The associated expense produces a single ASSISTANCE ledger debit. |
| **Before Initial Schema / M1 Migrations** | **`POL-07`** | Conditional baseline approval of **PRD v1.1** & **SRS v2.1** and unified approval roles (keeping M2–M7 `TBD`s gated) | **APPROVED (Conditional M1 Baseline)** — `PRD v1.1` & `SRS v2.1` approved for M1 non-prod schema/migrations; unified 3-role table adopted | **Md Robi** (`Admin` — holding `Organization representative`, `Project owner`, and `Technical lead`) | **2026-12-06** | Conditional M1 baseline approval; Milestones 2–7 TBDs remain gated. Same person fulfills Organization representative, Project owner, and Technical lead roles (Project supervisor: N/A). |
| **Before Initial Schema / M06 & M10** | **`POL-14A`** | `1..many` receipt history with max 1 `ACTIVE` per source and linear `replaces_receipt_id` *(format/wording deferred to M5 via `POL-14B`)* | **APPROVED** — `1..many` receipt history, max 1 `ACTIVE` per source, linear `replaces_receipt_id` chain | **Md Robi** (`Admin`) | **2026-12-06** | Approved as proposed. Preserve historical receipts; allow at most one `ACTIVE` receipt per donation or contribution payment; retain the linear replacement chain. Receipt numbering format and detailed reissue/cancellation wording remain deferred under POL-14B. |
| **Before Specific SQL Migrations (M06/07/10)** | **`POL-05`** | Committee approval ref/date & evidence file policy | **APPROVED** — Mandatory committee approval evidence file for all refunds and committee-approved expenses (incl. beneficiary assistance); routine expenses `<= BDT 5,000` exempt | **Md Robi** (`Admin`) | **2026-12-06** | `refunds.approval_evidence_file_id` is `NOT NULL` (M06); `chk_expenses_amount_and_rules` enforces `approval_evidence_file_id IS NOT NULL` whenever committee approval applies (M10). |
| **Before Live Neon Migration Execution (M1)** | **`POL-17A`** | Neon project isolation model, co-located Vercel/Neon region, and non-prod branch | **APPROVED (Non-Prod Architecture)** — Dedicated non-prod Neon project (Singapore `ap-southeast-1` + Vercel `sin1`), root dev/staging baseline + temp test branches, separate prod project later | **Md Robi** (`Admin`) | **2026-12-06** | Pooled `DATABASE_URL` + direct `DATABASE_URL_UNPOOLED`. Non-prod Migrations 01–10 executed and verified (`TECH-02`); no prod DB/migration authorized. |
| **Before M1 Baseline Config Seed / M4** | **`POL-01`** | Initial designated permanent fund for monthly contributions *(deferrable past M1 DDL)* | *(Blank)* | *(Blank)* | *(Blank)* | *(Blank)* |
| **Before M1 Baseline Config Seed / M4** | **`POL-02`** | Initial monthly contribution amount in BDT *(deferrable past M1 DDL)* | *(Blank)* | *(Blank)* | *(Blank)* | *(Blank)* |
