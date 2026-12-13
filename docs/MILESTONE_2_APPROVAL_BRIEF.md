# KWOMS Milestone 2 Organizational Approval Brief

**Status:** Approved Scope for Milestone 2 (`2026-12-07` via [`docs/KWOMS_Milestone_2_Owner_Approval_Handoff.md`](./KWOMS_Milestone_2_Owner_Approval_Handoff.md); `POL-11` Emergency Recovery Custodians & `POL-12` Live SMS Vendor/Sender ID Remain Explicitly Gated)  
**Baseline:** Milestone 1 schema, SQL Migrations 01–10, and non-production Neon verification are complete and committed (`cb7f5cd`).  
**Scope:** Records the Milestone 2 policy and technical validation decisions (**`POL-08`**, **`POL-09`**, **`POL-10`**, **`POL-11`**, **`POL-12`**, **`TECH-03`**, **`TECH-09`**) approved on **`2026-12-07`** by **Md Robi** (explicitly acting as both **Organization Owner** and **Technical Lead**), authorizing Milestone 2 non-production implementation within the bounded scope below.

> **Governance Rules:**
> - All policy IDs (`POL-01`–`POL-19`, `TECH-01`–`TECH-09`) and prior Milestone 1 approval records (`POL-04`, `POL-05`, `POL-07`, `POL-14A`, `POL-17A`) are preserved untouched.
> - **Explicitly gated / deferred items (`2026-12-07`):**
>   1. **Two independent emergency recovery custodian identities and confirmations (`POL-11`):** Emergency recovery remains **gated/inactive** until both custodian identities and confirmations are supplied and recorded.
>   2. **Live SMS vendor selection and sender ID (`POL-12`):** Deferred; Milestone 2 uses a provider-independent `SmsProvider` interface + `development`/`test`-only sandbox (`preview`/`production` blocked).
>   3. **Production deployment & production configuration:** Strictly prohibited in Milestone 2 (`POL-07` / `POL-17A` M7 production gate).

**Authoritative sources reviewed:**
- `AGENTS.md`
- `docs/KWOMS_Milestone_2_Owner_Approval_Handoff.md`
- `docs/DECISION_REGISTER.md`
- `docs/MILESTONE_1_APPROVAL_BRIEF.md`
- `docs/DECISIONS_AND_OPEN_ITEMS.md`
- `docs/BUSINESS_RULES.md`, `docs/ARCHITECTURE.md`, `docs/VERCEL_RUNTIME.md`, `docs/NEON_DATABASE.md`, `docs/STRICT_CONSTRAINTS.md`
- `source_documents/KWOMS_Project_Brief_PRD_v1.1_Nextjs_Vercel.docx`
- `source_documents/KWOMS_SRS_v2.1_Nextjs_Vercel.docx`
- `prisma/schema.prisma`

---

## 1. Milestone 2 Technical & Schema Alignment

- **Existing Milestone 1 tables (`cb7f5cd`):** `users` (`uq_single_active_admin`), `otp_challenges` (`chk_otp_challenges_bounds`), `auth_sessions` (`chk_auth_sessions_expiry_order`), `admin_handover_records` (`chk_admin_handover_distinct_admins`), and `audit_logs` (`trg_audit_logs_immutable`).
- **Authorized Milestone 2 schema additions (Migration 11, reviewed & non-production only):**
  1. **`TECH-09` Option B (`RateLimitRecord` / `rate_limit_records`):** PostgreSQL-backed atomic rate-limiting table with expiry/cleanup support (`scope`, `identifier_hash`, `window_start`, `window_expires_at`, `hit_count`, `blocked_until`) plus edge-level IP protection.
  2. **`POL-10` Action-Bound Single-Use Fresh OTP (`SensitiveActionKey` + `OtpChallenge` binding):** Adds the 14-value `SensitiveActionKey` enum and binds `otp_challenges` (`session_id`, `sensitive_action`, optional `action_resource_id`) so every `SENSITIVE_ACTION` authorization is bound to its intended action and session, expires after 10 minutes, and is atomically consumed on single use (`status = 'VERIFIED' -> 'CONSUMED'`).

---

## 2. Decision `POL-08` (`TBD-02`): OTP Validity, Resend Cooldown, Max Attempts, Length & Format

- **Status:** **`APPROVED` (`2026-12-07`, Option A)**
- **Approved Specification:**
  - **Length & format:** **6 numeric digits**, stored/handled as a string so leading zeroes are preserved (`000000`–`999999`, CSPRNG).
  - **Validity:** **5 minutes** (`300s`).
  - **Resend cooldown & cap:** **60 seconds** cooldown; maximum **3 sends per phone number per 15-minute window**.
  - **Maximum verification attempts:** **5** (`max_attempts = 5`); locks challenge (`LOCKED`) on 5th failed attempt.
  - **Cryptographic storage & rotation:** Keyed **HMAC-SHA256** (`code_hash`); never store plaintext OTP, never log/return OTP in public API responses, and support HMAC secret rotation.
  - **Supersession & rate limiting:** Issuing/resending supersedes any prior `PENDING` challenge for the same phone+purpose; rate-limited by both **phone number and IP address**.
- **Approver:** **Md Robi** (`Organization Owner` & `Technical Lead`) — **Approval Date:** `2026-12-07`

---

## 3. Decision `POL-09` (`TBD-03`): Session Idle Timeout, Absolute Lifetime & `SameSite` Policy

- **Status:** **`APPROVED` (`2026-12-07`, Option A)**
- **Approved Specification:**
  - **Admin sessions:** **30 minutes** idle timeout; **12 hours** absolute lifetime; maximum **1** active session (a new admin login revokes prior active admin sessions).
  - **Member sessions:** **24 hours** idle timeout; **7 days** absolute lifetime; maximum **3** concurrent sessions.
  - **Token & cookie attributes:** Opaque **32-byte cryptographically random** token stored strictly as its **SHA-256 hash** (`token_hash`); host-only cookie **`__Host-kwoms_session`** (`HttpOnly=true`, `Secure=true` in deployed HTTPS environments, `SameSite=Lax`, `Path=/`, omit `Domain`).
  - **Refresh rule:** Idle timeout may be refreshed only by qualifying activity; `absolute_expires_at` is immutable and never extended by activity.
- **Approver:** **Md Robi** (`Organization Owner` & `Technical Lead`) — **Approval Date:** `2026-12-07`

---

## 4. Decision `POL-10` (`TBD-04`): Sensitive-Action Catalogue & Fresh-OTP Re-Authentication Timeout

- **Status:** **`APPROVED` (`2026-12-07`, Options A1 + B2 + C1 — Action-Bound & Single-Use)**
- **Negative-Balance Override Conflict Resolution (`FR-11-09` vs `PRD 6.5` / `BUSINESS_RULES.md` / `BR-56`):** Resolved in favor of the stricter control — **fresh OTP is required for negative-balance overrides** alongside committee approval reference and date, reason, and supporting evidence (`POL-05`).
- **Fresh-OTP Re-Authentication Rules:**
  - Verified within the preceding **10 minutes** (`verified_at >= now - 10m`).
  - **Bound to its intended action** (`SensitiveActionKey`) and requesting session (`session_id`).
  - **Single-use:** Must be atomically consumed (`VERIFIED -> CONSUMED`) when the sensitive action executes; one OTP never authorizes unlimited actions within 10 minutes.
  - Handover (`ADMIN_HANDOVER`) and recovery (`ADMIN_RECOVERY`) authorizations are always single-use.
- **Approved 14-Item Sensitive-Action Catalogue (Preserved Verbatim — Do Not Silently Add, Remove, or Rename):**
  1. `ADMIN_STANDARD_HANDOVER` — Standard administrator handover initiation/completion (`STANDARD_HANDOVER`, M2).
  2. `ADMIN_EMERGENCY_RECOVERY` — Emergency administrator recovery completion (`ADMIN_RECOVERY`, M2 — gated until `POL-11` custodians confirmed).
  3. `SETTINGS_SMS_UPDATE` — SMS provider / sensitive security settings updates (`FR-18-04`, `FR-18-05`, M2).
  4. `AUDIT_LOG_EXPORT` — Audit-log export (`FR-17-05`, M2; viewing remains admin-only and audited).
  5. `EXPENSE_NEGATIVE_BALANCE_OVERRIDE` — Negative-balance override expense confirmation (`FR-11-09` + `PRD 6.5` / `BR-56`, M3).
  6. `EXPENSE_COMMITTEE_CONFIRM` — Expense confirmation above BDT 5,000 and beneficiary assistance confirmation (`FR-11-04`, `FR-11-06`, M3/M6).
  7. `FUND_TRANSFER_EXECUTE` — Inter-fund transfers (`FundTransfer`, `FR-10-03`, M3).
  8. `LEDGER_ADJUSTMENT_CREATE` — Ledger reversals and adjustments (`LedgerAdjustment`, including full contribution payment reversal, M3/M4).
  9. `OPENING_BALANCE_CREATE` — Opening balance creation (`OpeningBalance`, M3).
  10. `REFUND_PROCESS` — Refund approval/execution (`Refund`, M5).
  11. `RECEIPT_OR_OFFLINE_OVERRIDE` — Receipt cancellation or replacement/reissue (`POL-14A`) and offline verification above BDT 5,000 (M4/M5).
  12. `CONTRIBUTION_CONFIG_UPDATE` — Designated contribution permanent fund change & monthly contribution rate change (`POL-01` / `POL-02`, `FR-09-05`, `FR-18-01`, M4).
  13. `PAYMENT_CONFIG_UPDATE` — Payment method / provider configuration changes (`FR-18-03`, M5).
  14. `BENEFICIARY_MEDIA_PUBLISH` — Beneficiary media publication approval (`FR-13-07`, `BR-54`, M6).
- **Approver:** **Md Robi** (`Organization Owner` & `Technical Lead`) — **Approval Date:** `2026-12-07`

---

## 5. Decision `POL-11` (`TBD-13`): Initial Active Administrator Identity, Handover & Emergency Recovery Custodians

- **Status:** **`PARTIALLY APPROVED` (`2026-12-07`, Options A1 + B1 + C1 Framework)**
- **Confirmed (`2026-12-07`):**
  - **Initial active administrator:** **Md Robi** is confirmed as the initial `ACTIVE` `ADMIN`.
  - **Bootstrap:** Environment/deployment-secret driven (`INITIAL_ADMIN_FULL_NAME`, `INITIAL_ADMIN_PHONE` via `.env.local`/secrets — never committed to Git); idempotent and refuses to create a second active admin (`uq_single_active_admin`).
  - **Standard handover (`STANDARD_HANDOVER`):** Atomic DB transaction requiring fresh `ADMIN_HANDOVER` OTP from outgoing admin **and** fresh `ADMIN_HANDOVER` OTP from incoming admin, deactivating outgoing admin, revoking outgoing admin sessions, activating incoming admin, and recording `AdminHandoverRecord` + `AuditLog`.
- **Still Pending / Gated (`Do NOT Activate Emergency Recovery`):**
  - **Two independent emergency recovery custodian identities and confirmations** have **not yet been supplied**.
  - Emergency recovery (`EMERGENCY_RECOVERY`) requires two-person custodian approval, identity verification, evidence recording (`evidence_file_id` + `custodian_verification_ref`), single-use incoming-admin OTP (`ADMIN_RECOVERY`), and revocation of old admin sessions — and **must remain blocked/disabled** until both custodians and their confirmations are recorded.
- **Approver:** **Md Robi** (`Organization Owner` & `Technical Lead`) — **Approval Date:** `2026-12-07`

---

## 6. Decision `POL-12` (`TBD-08`): SMS Provider, Sender Identity, OTP Templates & Sandbox

- **Status:** **`APPROVED` (`2026-12-07`, Option C1 — Abstraction & Dev/Test Sandbox; Live Vendor & Sender ID Deferred)**
- **Approved Specification:**
  - Implement a provider-independent `SmsProvider` abstraction + `SandboxSmsProvider` restricted strictly to `development` and `test` environments (hard-blocked in `preview` and `production`).
  - Never expose OTP values in public API responses or logs; any test inspection of OTP codes is restricted strictly to a private test-only harness (`NODE_ENV === "test"`).
  - **Approved OTP SMS Templates:**
    - Login: `KWOMS: Your login verification code is {CODE}. Valid for {MINUTES} minutes. Do not share this code with anyone.`
    - Sensitive Action / Handover: `KWOMS Security: Your verification code for {ACTION} is {CODE}. Valid for {MINUTES} minutes. Never share this code.`
    - Emergency Recovery: `KWOMS Security: Your administrator recovery code is {CODE}. Valid for {MINUTES} minutes. Never share this code.`
  - **Deferred:** Live SMS vendor selection and BTRC sender ID selection remain owner decisions for a later stage.
- **Approver:** **Md Robi** (`Organization Owner` & `Technical Lead`) — **Approval Date:** `2026-12-07`

---

## 7. Technical Validation `TECH-03`: Cookies, CSRF & Origins

- **Status:** **`APPROVED` (`2026-12-07`, Option A)**
- **Approved Controls:**
  - Host-only `__Host-kwoms_session` cookie (`Secure`, `HttpOnly`, `SameSite=Lax`, `Path=/`, omit `Domain`), with separate cookies/configuration for localhost development, preview, and production (local dev must not weaken preview/production).
  - Validate request `Origin` against an exact server-configured allowlist (`ALLOWED_ORIGINS` / `NEXT_PUBLIC_APP_URL`); do not blindly trust `Host` or forwarded headers; no wildcard credentialed CORS.
  - **Session-bound signed double-submit CSRF token** (`X-KWOMS-CSRF` + cookie) tied to the active session via HMAC-SHA256 (never rely solely on unsigned cookie/header equality); reject untrusted cross-origin state-changing requests.
- **Approver:** **Md Robi** (`Organization Owner` & `Technical Lead`) — **Approval Date:** `2026-12-07`

---

## 8. Technical Validation `TECH-09`: Rate Limiting

- **Status:** **`APPROVED` (`2026-12-07`, Option B — Neon `RateLimitRecord` + Edge IP Protection)**
- **Approved Controls:**
  - Neon PostgreSQL-backed `RateLimitRecord` (`rate_limit_records`) via reviewed Milestone 2 SQL migration (Migration 11), using atomic PostgreSQL `INSERT ... ON CONFLICT DO UPDATE` operations so concurrent requests cannot race past limits.
  - Complementary edge-level coarse IP protection; no in-memory-only rate limiter in serverless production.
  - Explicit expiry/cleanup behavior for old records; never store plaintext OTPs, secrets, or unnecessary sensitive data in rate-limit rows.
- **Approver:** **Md Robi** (`Organization Owner` & `Technical Lead`) — **Approval Date:** `2026-12-07`

---

## 9. Summary Sign-Off & Milestone 2 Readiness Status (`2026-12-07`)

| ID | Topic | Approved Choice | Status | Remaining Gate | Approver & Date |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`POL-08`** | OTP policy | Option A | **`APPROVED`** | None for M2 | Md Robi (`Owner & Tech Lead`), `2026-12-07` |
| **`POL-09`** | Session policy | Option A | **`APPROVED`** | None for M2 | Md Robi (`Owner & Tech Lead`), `2026-12-07` |
| **`POL-10`** | Sensitive-action auth | A1 + B2 + C1 (action-bound single-use) | **`APPROVED`** | None for M2 | Md Robi (`Owner & Tech Lead`), `2026-12-07` |
| **`POL-11`** | Admin bootstrap, handover & recovery | A1 + B1 + C1; Md Robi initial admin | **`PARTIALLY APPROVED`** | **2 emergency recovery custodian identities & confirmations pending** (recovery disabled until resolved) | Md Robi (`Owner & Tech Lead`), `2026-12-07` |
| **`POL-12`** | SMS abstraction & sandbox | C1 | **`APPROVED`** | Live SMS vendor & sender ID deferred | Md Robi (`Owner & Tech Lead`), `2026-12-07` |
| **`TECH-03`** | Cookies, CSRF & origins | Option A | **`APPROVED`** | None for M2 | Md Robi (`Owner & Tech Lead`), `2026-12-07` |
| **`TECH-09`** | Rate limiting | **Option B** (`RateLimitRecord` + edge IP) | **`APPROVED`** | Migration 11 review & non-prod Neon verification | Md Robi (`Owner & Tech Lead`), `2026-12-07` |
