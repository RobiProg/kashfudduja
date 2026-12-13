# KWOMS --- Milestone 2 Owner Approval Handoff

**Approval date:** 2026-12-07\
**Project:** Kashfudduja Welfare Organization Management System (KWOMS)\
**Purpose:** Record the owner's approved Milestone 2 decisions so the
coding agent can update project governance documents and implement only
the authorized scope.

------------------------------------------------------------------------

## 1. Authority and approval

The user explicitly confirmed that they are both:

-   The organization owner; and
-   The technical lead for KWOMS.

The user explicitly approved the decisions documented below in both
roles on **2026-12-07**.

The project context identifies the user as **Md Robi**. The user
confirmed **Md Robi as the initial active administrator**.

Do not invent or add signatures, phone numbers, custodian identities, or
other personal details that have not been supplied.

## 2. Decision status summary

  -----------------------------------------------------------------------------
  Decision           Approved choice   Status            Important
                                                         qualification
  ------------------ ----------------- ----------------- ----------------------
  POL-08 --- OTP     Option A          **APPROVED**      Use the OTP controls
  policy                                                 in Section 3.

  POL-09 --- Session Option A          **APPROVED**      Use the session and
  policy                                                 cookie controls in
                                                         Section 4.

  POL-10 ---         A1 + B2 + C1      **APPROVED**      Action-bound,
  Sensitive-action                                       single-use fresh OTP;
  authorization                                          negative-balance
                                                         override requires
                                                         fresh OTP.

  POL-11 --- Initial A1 + B1 + C1      **PARTIALLY       Md Robi is confirmed
  administrator,                       APPROVED**        as initial
  handover and                                           administrator. Two
  recovery                                               independent emergency
                                                         recovery custodians
                                                         are still
                                                         unidentified.

  POL-12 --- SMS     C1                **APPROVED**      Provider-independent
  provider approach                                      abstraction and
                                                         sandbox are approved.
                                                         Live vendor and sender
                                                         identity remain
                                                         deferred.

  TECH-03 ---        Option A          **APPROVED**      Apply strict host-only
  Cookies, CSRF and                                      cookie, origin and
  origins                                                CSRF controls.

  TECH-09 --- Rate   **Option B**      **APPROVED**      Neon-backed
  limiting                                               `RateLimitRecord` plus
                                                         edge-level IP
                                                         protection. A
                                                         migration is
                                                         authorized subject to
                                                         normal migration
                                                         review and testing.
  -----------------------------------------------------------------------------

**Important:** TECH-09 Option B is the owner's final approved choice. Do
not substitute Option A (managed distributed Redis/edge provider).

## 3. POL-08 --- OTP policy (Option A, approved)

Implement the following policy:

-   OTP length: **6 numeric digits**.
-   Store OTP as a string so leading zeroes are preserved.
-   OTP validity: **5 minutes**.
-   Resend cooldown: **60 seconds**.
-   Maximum sends: **3 per phone number per 15-minute window**.
-   Maximum verification attempts: **5**.
-   Store OTP using keyed **HMAC-SHA256**; do not store plaintext OTP.
-   Rate-limit by both **phone number and IP address**.
-   A resend must invalidate or supersede the previous pending
    challenge.
-   Never log, expose, or return OTP values in public API responses.
-   Protect and support rotation of the HMAC secret.

## 4. POL-09 --- Session policy (Option A, approved)

### Admin sessions

-   Idle timeout: **30 minutes**.
-   Absolute lifetime: **12 hours**.
-   Maximum active sessions: **1**.
-   A new admin login revokes the previous admin session.

### Member sessions

-   Idle timeout: **24 hours**.
-   Absolute lifetime: **7 days**.
-   Maximum concurrent sessions: **3**.

### Session token and cookie

-   Generate an opaque **32-byte cryptographically random** session
    token.
-   Store only the **SHA-256 hash** of the token.
-   Cookie name: `__Host-kwoms_session`.
-   `HttpOnly=true`.
-   `Secure=true` in deployed environments.
-   `SameSite=Lax`.
-   `Path=/`.
-   Omit the `Domain` attribute.

Idle timeout may be refreshed only by qualifying activity. Absolute
lifetime must never be extended by activity.

## 5. POL-10 --- Sensitive-action authorization (A1 + B2 + C1, approved)

-   Use an explicit catalogue of the **14 sensitive actions** already
    listed in `docs/MILESTONE_2_APPROVAL_BRIEF.md`. Preserve that
    catalogue; do not silently add, remove, or rename actions.
-   Require a fresh OTP verified within the preceding **10 minutes**.
-   Bind each OTP authorization to its intended action.
-   Each action-bound authorization is **single-use** and must be
    consumed when used. A successful OTP must not authorize unlimited
    sensitive actions during the 10-minute window.
-   Handover and recovery authorizations must always be single-use.
-   A negative-balance override requires fresh OTP authorization.
-   For a negative-balance override, also record:
    -   Committee approval reference and date;
    -   Reason; and
    -   Supporting evidence.
-   Resolve the existing requirement conflict in favor of this stricter
    control: fresh OTP is required for negative-balance overrides.
-   Check whether the current schema supports action-bound
    authorization. If a schema change is needed, follow the project's
    migration governance and test requirements.

## 6. POL-11 --- Initial administrator, handover and recovery (partially approved)

### Confirmed

-   **Md Robi is the confirmed initial active administrator.**
-   The owner approved the A1 + B1 + C1 framework for bootstrap,
    handover and emergency recovery.
-   Bootstrap must use environment/deployment secrets; never commit
    phone numbers or secrets.
-   Bootstrap must be idempotent and must refuse to create a second
    active administrator.
-   Standard handover:
    1.  Require fresh OTP from the outgoing administrator.
    2.  Require fresh OTP from the incoming administrator.
    3.  Perform the transfer atomically in a database transaction.
    4.  Deactivate the outgoing administrator.
    5.  Revoke the outgoing administrator's sessions.
    6.  Activate the incoming administrator.
    7.  Record the handover and audit event.

### Still pending --- do not treat POL-11 as fully approved

The identities and confirmations of **two independent emergency recovery
custodians** have not yet been provided.

Emergency recovery must require two-person approval; merely listing two
custodians is not sufficient. The approved recovery framework includes:

-   Two independent custodians and two-person approval;
-   Identity verification;
-   Evidence recording;
-   Fresh OTP for the incoming administrator;
-   Single-use recovery authorization; and
-   Revocation of the old administrator's sessions.

**Gate:** Do not activate or finalize the emergency recovery process,
and do not mark POL-11 fully approved, until both custodian identities
and their confirmations have been supplied and recorded through the
project's approval process.

Do not invent custodian names or contact details.

## 7. POL-12 --- SMS provider approach (C1, approved)

-   Implement a provider-independent `SmsProvider` abstraction.
-   Provide a sandbox suitable for development and automated tests only.
-   Define and approve OTP message templates.
-   Do not select or hard-code a live SMS vendor yet.
-   Do not select or hard-code a sender ID yet.
-   Live vendor and sender identity remain owner decisions for a later
    stage.
-   Sandbox mode must never be enabled in preview or production.
-   Never expose OTP values in public API responses.
-   Any test-only access to an OTP must be restricted to a controlled
    private test harness.

## 8. TECH-03 --- Cookies, CSRF and origins (Option A, approved)

-   Use the host-only `__Host-kwoms_session` cookie with:
    -   `Secure`;
    -   `HttpOnly`;
    -   `SameSite=Lax`;
    -   `Path=/`; and
    -   No `Domain` attribute.
-   Use separate cookies/configuration for preview and production
    environments.
-   Validate request `Origin` against an exact, server-configured
    allowlist.
-   Use a session-bound signed double-submit token or synchronizer-token
    design.
-   Do not rely only on equality between an unsigned CSRF cookie and
    request header.
-   Reject untrusted cross-origin state-changing requests.
-   Do not blindly trust `Host` or forwarded headers.
-   Do not use wildcard credentialed CORS.
-   Keep localhost development configuration separate; it must not
    weaken preview or production security.

## 9. TECH-09 --- Rate limiting (Option B, approved)

The owner approved **Option B: Neon-backed `RateLimitRecord` plus
edge-level IP protection**.

Implementation requirements:

-   Use PostgreSQL/Neon-backed records for the application rate-limit
    state.
-   Add or use the `RateLimitRecord` model/table as required by the
    approved design.
-   Add edge-level coarse IP protection as a complementary layer.
-   Do not use an in-memory-only limiter for serverless production.
-   Ensure concurrent requests cannot bypass limits through race
    conditions; use appropriate atomic database operations/transactions.
-   Define expiry/cleanup behavior for old rate-limit records.
-   Avoid logging OTPs, secrets, or unnecessary sensitive data in
    rate-limit records.
-   A schema migration is authorized, but it must follow the normal
    project migration governance, review, validation, and test process.
-   Do not deploy to production as part of this work.

## 10. Instructions to the coding agent

Use the repository's existing governance and implementation documents as
the source of truth. In particular, inspect:

-   `AGENTS.md`
-   `docs/DECISION_REGISTER.md`
-   `docs/DECISIONS_AND_OPEN_ITEMS.md`
-   `docs/BUSINESS_RULES.md`
-   `docs/MILESTONE_1_APPROVAL_BRIEF.md`
-   `docs/MILESTONE_2_APPROVAL_BRIEF.md`
-   PRD v1.1 and SRS v2.1, if present
-   `prisma/schema.prisma`
-   Existing migrations and authentication/security implementation

### Required documentation updates

Update these files:

1.  `docs/MILESTONE_2_APPROVAL_BRIEF.md`
2.  `docs/DECISION_REGISTER.md`
3.  `docs/DECISIONS_AND_OPEN_ITEMS.md`

Record the approval date as **2026-12-07** and record that the owner
approved the listed decisions as both organization owner and technical
lead.

Preserve all existing policy IDs (`POL-01` through `POL-19`) and
technical decision IDs (`TECH-01` through `TECH-09`). Preserve all
earlier approvals and historical decision records. Do not renumber or
overwrite unrelated decisions.

Set the statuses exactly as follows:

-   POL-08: `APPROVED`
-   POL-09: `APPROVED`
-   POL-10: `APPROVED`
-   POL-11: `PARTIALLY APPROVED` (or the repository's equivalent status,
    with the unresolved custodian gate explicit)
-   POL-12: `APPROVED`
-   TECH-03: `APPROVED`
-   TECH-09: `APPROVED`

Keep the following items explicitly open/deferred:

-   Two independent emergency recovery custodian identities and
    confirmations (POL-11).
-   Live SMS vendor selection (POL-12).
-   SMS sender ID selection (POL-12).

### Implementation boundaries

-   Implement only work authorized by the approved decisions and the
    current Milestone 2 scope.
-   Do not assume that approval of a policy means its implementation is
    already complete.
-   Do not weaken any approved security requirement for convenience.
-   Do not activate emergency recovery while POL-11's custodian gate is
    unresolved.
-   Do not select an SMS vendor or sender ID without a separate owner
    decision.
-   Do not alter production environment configuration or deploy anything
    to production.
-   Do not commit or push automatically unless separately instructed.
-   Do not change unrelated requirements, policy IDs, Milestone 1
    approvals, or database invariants.

### Validation and final report

After editing/implementation, run the relevant project checks, including
formatting, type checking, linting, tests, Prisma validation, migration
status, and build checks where applicable.

For any migration:

-   Review the SQL and Prisma schema diff.
-   Confirm migration ordering and rollback/forward safety according to
    project conventions.
-   Test against the approved non-production Neon database only.
-   Never point tests or migration commands at production.
-   Report exactly which database environment was used without exposing
    credentials.

In your final report, include:

1.  Files changed.
2.  Decisions recorded and their statuses.
3.  Implementation completed versus implementation still pending.
4.  Any schema or migration changes.
5.  Checks run and their results.
6.  Any unresolved risks or owner inputs.
7.  Git status, including whether changes are uncommitted.
8.  Confirmation that no production deployment occurred.

------------------------------------------------------------------------

## 11. Approval boundary

This document records owner approval of the decision choices above. It
does **not** mean that implementation, testing, migration, deployment,
or production release has already happened.

Milestone 2 implementation may proceed within the approved scope.
Emergency recovery remains gated until the two independent custodians
are identified and confirmed. Live SMS vendor and sender ID remain
deferred.
