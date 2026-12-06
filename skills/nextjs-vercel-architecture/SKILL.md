# Next.js + Vercel Architecture Skill

Build a Next.js App Router modular monolith. Use Route Handlers for REST API `/api/v1`; keep domain logic in server-only TypeScript modules. No Express, separate backend server or always-running worker. Deploy on Vercel. Use Neon PostgreSQL + Prisma. Design around request-driven execution, idempotency, short DB transactions, external durable job execution and private object storage. See `docs/VERCEL_RUNTIME.md` and `docs/NEON_DATABASE.md`.
