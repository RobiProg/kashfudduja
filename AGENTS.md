# KWOMS – Agent Operating Rules

## Source of truth

1. Read `source_documents/KWOMS_Project_Brief_PRD_v1.1_Nextjs_Vercel.docx` and `source_documents/KWOMS_SRS_v2.1_Nextjs_Vercel.docx` before implementation.
2. Read `docs/DECISIONS_AND_OPEN_ITEMS.md`, `docs/ARCHITECTURE.md`, `docs/VERCEL_RUNTIME.md`, `docs/NEON_DATABASE.md`, `docs/BUSINESS_RULES.md` and `docs/STRICT_CONSTRAINTS.md`.
3. The SRS defines functional requirements; the PRD defines product scope and UX direction. If they conflict, stop and ask the project owner. Do not invent policy.
4. The project is one organization-specific product, not a multi-tenant SaaS.

## Architecture – non-negotiable

- Build the entire application with **Next.js App Router + TypeScript** as a modular monolith.
- Next.js owns public pages, member portal, admin dashboard, REST Route Handlers, authentication/session endpoints, server-side domain services and authorization.
- Use Next.js Route Handlers under `/api/v1` for the documented REST API.
- Keep domain logic in server-only modules. Client components are presentation/interaction only.
- **Do not add Express, a separate backend server, microservices, or a permanently running application worker.**
- Database: Neon PostgreSQL. ORM: Prisma.
- Deploy the application to Vercel. Keep dev/preview/staging/production configuration separate.
- Use private object storage for sensitive files. Provider remains TBD.
- Use Vercel Cron or an approved external scheduler for schedules. Durable retries/long-running work require persisted jobs and a Vercel-compatible execution provider; provider remains TBD.

## Financial and security rules

- Never use floating point for authoritative money calculations. Use Decimal and PostgreSQL NUMERIC.
- Financial source status + ledger transaction + ledger entries must commit atomically.
- Payment callbacks and critical financial commands must be idempotent.
- A browser redirect is never proof of payment. Verify with the provider server-side.
- Preserve confirmed history. Correct with reversal/adjustment, never silent mutation/deletion.
- Enforce role, ownership and object-level authorization server-side on every operation and file access.
- OTP and session tokens are never logged. Store only hashes where specified.
- No public beneficiary identities/documents. Anonymous donor identity is hidden from public and members, not from the administrator.
- Exactly one active administrator in V1. No committee user accounts; committee decisions are external and recorded with evidence.
- Zakat restrictions, campaign/fund consistency, transfer rules and approval thresholds are mandatory.

## Delivery discipline

- Work in small milestones. Before editing, state intended files and scope.
- Do not create migrations until the owner approves the data model and open policy decisions.
- Never use `prisma db push` for production.
- Add tests for every financial invariant, authorization boundary and retry/concurrency-sensitive workflow.
- Do not create fake dashboard metrics or realistic-looking unlabelled financial demo data.
- Label any seed/demo records clearly as demo data.
- Keep docs updated when a decision changes.
