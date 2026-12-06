# KWOMS Pre-Schema Organizational Approval Package (`POL-04`, `POL-07`, `POL-14A`)

**Status:** All three pre-schema decisions (POL-04, POL-07, and POL-14A) recorded as approved on 2026-12-06  
**Purpose:** Provides the exact decision statements, proposed wording, operational/architectural implications, explicit approve/reject sign-off fields, and post-approval document update checklists for the **three minimum decisions required before authoring `prisma/schema.prisma`**:
- **`POL-04`** — Assistance-to-Expense 1:1 Linkage
- **`POL-07`** — Conditional Baseline Sign-Off of PRD v1.1 & SRS v2.1 (and Harmonized Approval Roles)
- **`POL-14A`** — Receipt History Cardinality (`1..many`), One-Active Constraint, and Linear Reissue Structure

**Governance Rule:** POL-04, POL-07, and POL-14A are recorded as approved below. The same authorized approver, Md Robi, fulfills the Organization representative, Project owner, and Technical lead roles. This approval authorizes the Milestone 1 baseline and schema-authoring gate only; migration-specific gates `POL-05` and `POL-17A` remain separately required before Migrations 06–10 and live Neon execution. *(Migration-specific gates `POL-05` and `POL-17A` remain tracked separately in [`docs/MILESTONE_1_APPROVAL_BRIEF.md`](./MILESTONE_1_APPROVAL_BRIEF.md) before Migrations 06–10 and live Neon execution.)*

---

## Decision 1: `POL-04` — Assistance-to-Expense Linkage & Ledger Posting Representation

### 1. Exact Decision Requiring Approval
Confirm whether confirmed beneficiary assistance (`AssistanceRecord`) shall be modeled as a `1:1` specialization of `Expense` (producing one single `ASSISTANCE` ledger debit) or as an independent ledger-posting source separate from `expenses`.

### 2. Current Proposed Wording & Implications
- **Proposed Wording `[PROPOSED — Pending Owner Approval]`:**
  > Model `AssistanceRecord` as a strict `1:1` specialization of `Expense` (`assistance_records.expense_id` `UNIQUE NOT NULL` referencing `expenses.id`, where `expenses.category = 'BENEFICIARY_ASSISTANCE'`). Every confirmed beneficiary assistance grant creates one `Expense` (`CONFIRMED`, with mandatory external committee approval per `FR-11-06` and `FR-13-04`), one linked `AssistanceRecord`, and **one** `LedgerTransaction` (`tx_type = 'ASSISTANCE'`) with one fund `DEBIT` `LedgerEntry`.
- **Implications:**
  - **Financial & Ledger Integrity:** Guarantees a single fund debit per assistance event (eliminating double-counting or drift between `expenses` and `assistance_records`) and unifies fund-outflow queries across operational expenses, gateway fees, and beneficiary support.
  - **Migration Placement:** `Migration 07` creates `expenses` without referencing `assistance_records`; `Migration 08` creates `assistance_records` and installs `expense_id -> expenses(id) ON DELETE RESTRICT`; `Migration 10` installs the trigger verifying `expenses.category = 'BENEFICIARY_ASSISTANCE'`.
  - **Privacy Boundary (`FR-13-02`, `FR-13-09`, `BR-53`):** Server-side transparency/expense views must redact beneficiary identities and private notes on `BENEFICIARY_ASSISTANCE` expenses, exposing only permitted aggregate assistance figures to members.
  - **Consequence of Rejection:** Modeling `AssistanceRecord` independently requires adding a 7th typed nullable source FK (`assistance_record_id`) on `ledger_transactions`, duplicating fund/campaign/amount/committee-approval columns onto `assistance_records`, and querying two outflow tables for expense reports.

### 3. Decision Sign-Off (`POL-04`)
- **Selection:**
  - `[x]` **APPROVED** — Adopt the proposed `1:1` `AssistanceRecord -> Expense` specialization (`ASSISTANCE` ledger debit).
  - `[ ]` **REJECTED** — Request alternative design (specify below).
- **Approver Name:** Md Robi
- **Approver Role:** Admin
- **Approval Date:** 2026-12-06
- **Conditions / Rationale (if any):** Approved as proposed. Each AssistanceRecord must have exactly one
  associated Expense, categorized as BENEFICIARY_ASSISTANCE.
  The associated expense produces a single ASSISTANCE ledger debit.
### 4. Documents Requiring Update After `POL-04` Approval
- `docs/DECISION_REGISTER.md` (update `POL-04` status from `Undecided` to `Approved` with date/approver)
- `docs/DECISIONS_AND_OPEN_ITEMS.md` (mark `POL-04` resolved)
- `docs/MILESTONE_1_APPROVAL_BRIEF.md` (record sign-off in Section 7)
- `docs/BUSINESS_RULES.md` (optional clarifying cross-reference noting `1:1` `AssistanceRecord -> Expense` representation)
- `prisma/schema.prisma` & Migrations 07, 08, 10 (authorized only once `POL-07` and `POL-14A` are also approved)

---

## Decision 2: `POL-07` — Conditional Baseline Sign-Off of PRD v1.1 & SRS v2.1 (and Harmonized Roles)

### 1. Exact Decision Requiring Approval
Formally approve **PRD v1.1** (`KWOMS_Project_Brief_PRD_v1.1_Nextjs_Vercel.docx`) and **SRS v2.1** (`KWOMS_SRS_v2.1_Nextjs_Vercel.docx`) as the Version 1 baseline specification—authorizing **Milestone 1 non-production Prisma schema and migration work** while keeping Milestone 2–7 `TBD` items gated—and adopt the harmonized 3-role approval structure across both documents.

### 2. Current Proposed Wording & Implications
- **Approved Wording `[APPROVED — 2026-12-06]`:**
  > Grant conditional organizational baseline approval to **PRD v1.1** and **SRS v2.1** for Milestone 1 non-production database schema and migration development, explicitly keeping all Milestone 2–7 unresolved policies (`POL-01`, `POL-02`, `POL-03A/B/C`, `POL-06`, `POL-08`–`POL-13`, `POL-14B`, `POL-15`, `POL-16`, `POL-17B/C`, `POL-18`, `POL-19`, `DEF-01`–`DEF-03`) unapproved and gated in `docs/DECISION_REGISTER.md`. Harmonize the approval tables in both documents to three consistent roles: **`Organization representative`**, **`Project owner`**, and **`Technical lead`** (with optional `Project supervisor (if applicable)` if distinct from `Project owner`).
- **Implications:**
  - **Milestone 1 Unblocking:** Authorizes `prisma/schema.prisma` authoring (once `POL-04` and `POL-14A` are also approved) and non-production Neon migrations (once `POL-05` and `POL-17A` are approved) without forcing premature vendor/policy guesses.
  - **Production Protection:** Production migrations and production deployment remain gated until Milestone 2–7 policies, backup/restore verification (`AC-21`), and remaining SRS/PRD traceability corrections (`POL-02`/`TBD-16`, `FR-11-09` vs `BR-56`, duplicate `NFR` IDs) are resolved.
  - **Consequence of Rejection:** All Milestone 1 Prisma schema and migration work remains paused until the revised PRD/SRS baselines or all `TBD` items are resolved.

### 3. Decision Sign-Off (`POL-07`)
- **Selection:**
  - `[x]` **APPROVED (Conditional M1 Baseline)** — Approve PRD v1.1 and SRS v2.1 for Milestone 1 non-production schema/migrations with Milestone 2–7 `TBD`s remaining gated, and adopt the unified 3-role approval table.
  - `[ ]` **REJECTED** — Hold baseline approval pending revisions (specify below).

**Status:** APPROVED — 2026-12-06. Md Robi explicitly confirmed that they hold all three approval roles: Organization representative, Project owner, and Technical lead.

| Approval Role | Name | Signature / Confirmation | Date | Conditions / Notes |
| :--- | :--- | :--- | :--- | :--- |
| **Organization representative** | Md Robi | Approved — explicit confirmation | 2026-12-06 | Conditional M1 baseline approval; Milestones 2–7 TBDs remain gated. |
| **Project owner** | Md Robi | Approved — explicit confirmation | 2026-12-06 | Conditional M1 baseline approval; Milestones 2–7 TBDs remain gated. |
| **Technical lead** | Md Robi | Approved — explicit confirmation | 2026-12-06 | Conditional M1 baseline approval; Milestones 2–7 TBDs remain gated. |
| **Project supervisor** *(if distinct)* | N/A | Not a distinct role | 2026-12-06 | Same person fulfills Project owner role. |

### 4. Documents Requiring Update After `POL-07` Approval
- `source_documents/KWOMS_Project_Brief_PRD_v1.1_Nextjs_Vercel.docx` (update status note, harmonize Section 10 role labels, and record approved signers/dates; optionally apply `TBD-16` if confirmed)
- `source_documents/KWOMS_SRS_v2.1_Nextjs_Vercel.docx` (update Document Control status, harmonize Approval Table role labels, and record approved signers/dates)
- `docs/DECISION_REGISTER.md` (record `POL-07` conditional M1 baseline approval while preserving the M7 production release gate)
- `docs/DECISIONS_AND_OPEN_ITEMS.md` (update `POL-07` status note)
- `docs/MILESTONE_1_APPROVAL_BRIEF.md` (record sign-off in Section 7)

---

**Pre-schema approval gate summary:** POL-04, POL-07, and POL-14A are all recorded as approved on 2026-12-06. This closes the three minimum organizational decision gates for Prisma schema authoring. It does not approve unresolved policies for later milestones, authorize production deployment, or waive POL-05 and POL-17A before their specified migration/Neon execution stages.

---

## Decision 3: `POL-14A` — Receipt History Cardinality, One-Active Constraint & DB Structure

### 1. Exact Decision Requiring Approval
Confirm whether `Receipt` supports **`1..many` historical receipts** per `Donation` or `ContributionPayment` with **at most one `ACTIVE` receipt** and a linear replacement chain (reconciling SRS `FR-16-03` with SRS Section 9.3), rather than a strict `1..0..1` cardinality. *(Visible numbering format `KWOMS-YYYY-NNNNNN` `[PROPOSED]` and reissue/cancellation wording remain deferred to Milestone 5 under `POL-14B`.)*

### 2. Current Proposed Wording & Implications
- **Proposed Wording `[PROPOSED — Pending Owner Approval]`:**
  > Model `Donation` $\rightarrow$ `Receipt` and `ContributionPayment` $\rightarrow$ `Receipt` as **`1` to `0..*` (`1..many`)** historical records (`Receipt.status`: `ACTIVE | SUPERSEDED | CANCELLED`), enforcing a linear self-referencing replacement chain (`replaces_receipt_id` `UNIQUE`, `id <> replaces_receipt_id`, same parent source) and PostgreSQL partial unique indexes allowing **at most one `ACTIVE` receipt** per donation (`uq_active_receipt_donation`) and per contribution payment (`uq_active_receipt_contribution`).
- **Implications:**
  - **Audit & Compliance (`FR-16-03`, `FR-06-12`):** Supports controlled receipt replacement/reissue without erasing or mutating originally issued receipts, while guaranteeing only one receipt is currently `ACTIVE` per verified transaction.
  - **Schema & Migrations:** Sets `Receipt` relations as `1..many` in `prisma/schema.prisma`, creates `receipts` (`receipt_number TEXT UNIQUE`) + `receipt_number_seq` in `Migration 06`, and installs the `ACTIVE` partial unique indexes and linear-replacement integrity trigger in `Migration 10`.
  - **Consequence of Rejection:** Enforcing strict `1..0..1` per SRS Section 9.3 either disallows database-preserved reissues or requires introducing a separate `receipt_revisions` / `receipt_reissues` history table before `Migration 06`.

### 3. Decision Sign-Off (`POL-14A`)
- **Selection:**
  - `[x]` **APPROVED** — Adopt `1..many` receipt history with max 1 `ACTIVE` per source and linear `replaces_receipt_id` chain (`POL-14B` format/wording remains deferred to M5).
  - `[ ]` **REJECTED** — Retain `1..0..1` or specify alternative structure below.
- **Approver Name:** Md Robi
- **Approver Role:** Admin
- **Approval Date:** 2026-12-06
- **Conditions / Rationale (if any):** Approved as proposed. Preserve historical receipts; allow at most one `ACTIVE` receipt per donation or contribution payment; retain the linear replacement chain. Receipt numbering format and detailed reissue/cancellation wording remain deferred under POL-14B.

### 4. Documents Requiring Update After `POL-14A` Approval
- `source_documents/KWOMS_SRS_v2.1_Nextjs_Vercel.docx` (update Section 9.3 `Donation – Receipt` and `Contribution payment – Receipt` from `1 to 0..1` to `1 to many (max 1 active)` to match `FR-16-03`)
- `docs/DECISION_REGISTER.md` (mark `POL-14A` approved while keeping `POL-14B` `Undecided` for Milestone 5)
- `docs/DECISIONS_AND_OPEN_ITEMS.md` (mark `POL-14A` resolved while preserving `POL-14B` open)
- `docs/MILESTONE_1_APPROVAL_BRIEF.md` (record sign-off in Section 7)
- `prisma/schema.prisma` & Migrations 06, 10 (authorized only once `POL-04` and `POL-07` are also approved)
