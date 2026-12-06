# KWOMS – Next.js + Vercel Initiative

This starter package aligns the project around a **single Next.js modular monolith deployed on Vercel**.

## Start here

1. Read `AGENTS.md`.
2. Read both revised source documents in `source_documents/`.
3. Read `docs/DECISIONS_AND_OPEN_ITEMS.md`.
4. Read `docs/ARCHITECTURE.md`, `docs/VERCEL_RUNTIME.md`, `docs/NEON_DATABASE.md`, `docs/BUSINESS_RULES.md` and `docs/STRICT_CONSTRAINTS.md`.
5. Inspect both visual references in `design_references/`.
6. Use `prompts/00_READ_AND_REPORT.md` in AGY CLI. Do not ask the agent to code yet.

## Technology baseline

- Next.js App Router + TypeScript – entire application
- Next.js Route Handlers – REST API at `/api/v1`
- Server-only TypeScript domain/service modules – authoritative business rules and authorization
- Neon PostgreSQL – database
- Prisma – ORM and migrations
- Vercel – application hosting and deployment
- Vercel Cron / durable job execution provider – scheduled and retryable work; provider TBD
- Private S3-compatible object storage – provider TBD
- OTP-based authentication with secure HTTP-only cookie sessions
- OpenAPI 3.x – API contract

## What changed

The previous baseline used Next.js + Express, a separate worker and Linux VPS. The owner has changed the implementation decision:

- Remove Express entirely.
- Do not create a separate backend service.
- Do not depend on a persistent worker process.
- Deploy the Next.js application on Vercel.
- Keep Neon PostgreSQL and Prisma.

## Important

The revised documents are still pending organizational sign-off and have open policy/vendor decisions. Do not silently resolve TBD items. This package is an implementation initiative, not authorization to make production financial or security policy decisions.
