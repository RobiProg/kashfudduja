# Architecture – KWOMS

## Architectural style
A **Next.js modular monolith**. One codebase and one deployable Next.js application owns the public website, member portal, administrator dashboard, API, authentication, authorization and business logic.

## Runtime responsibilities
- **Next.js App Router:** public, member and admin pages/layouts; server rendering; route-level access checks for UX.
- **Route Handlers:** REST endpoints under `/api/v1`; input validation; HTTP status/error mapping; authentication/session boundary; invoke domain services.
- **Server-only domain modules:** membership, contributions, donations, payment, refunds, funds, ledger, expenses, beneficiaries, CMS, notifications, reports and audit.
- **Prisma:** typed data access and migrations.
- **Neon PostgreSQL:** authoritative records.
- **Private object storage:** files and evidence.
- **Vercel Cron / durable job provider:** scheduled reminders and retryable work; provider TBD.

No Express server. No separate API deployment. No microservices.

## Suggested code organization
```text
src/
  app/
    (public)/
    (auth)/
    (member)/
    (admin)/
    api/v1/
  components/
  modules/
    auth/
    membership/
    contributions/
    donations/
    payments/
    refunds/
    finance/
    beneficiaries/
    content/
    notifications/
    reports/
    audit/
    settings/
  lib/
    db/
    env/
    security/
    storage/
    observability/
  jobs/
  contracts/
  styles/
prisma/
  schema.prisma
  migrations/
```
This is a proposed organization, not a mandated exact folder tree. Keep domain modules independent of UI components.

## Boundary rules
1. Client components must never connect directly to Neon or hold provider secrets.
2. Route Handlers must not contain large blocks of domain policy. Validate, authenticate, authorize, call a domain service, map result.
3. Domain services must not import React/UI modules.
4. Do not duplicate financial rules in client code.
5. Use database transactions and explicit locking/constraints for cross-row financial invariants.
6. Treat every webhook as untrusted until server-side verification succeeds.
7. Keep private file access behind authorization and short-lived signed URLs.
8. Do not use process memory as a job queue, session store or source of truth.

## Deployment topology
Vercel hosts the Next.js application and invokes Route Handlers as request-driven functions. Neon is the managed PostgreSQL service. Object storage, SMS/OTP and payment providers are external integrations. A durable job provider/scheduler is TBD.
