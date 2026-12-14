# Strict Constraints

1. **Single Next.js application:** Next.js App Router + TypeScript for the entire product. No Express backend.
2. **Vercel deployment:** Do not design for Linux VPS, Nginx or an always-running app process.
3. **No persistent worker assumption:** Vercel-compatible scheduled and durable job execution only; provider TBD.
4. **Neon PostgreSQL + Prisma:** authoritative database and ORM.
5. **Money precision:** no floating point for authoritative calculations; use Decimal and PostgreSQL NUMERIC.
6. **Ledger integrity:** atomic, idempotent, auditable posting. Correct through reversal/adjustment.
7. **Payment verification:** server-side provider verification; never trust browser redirect.
8. **Zakat:** no transfer involving Zakat; restricted donations and spending.
9. **Campaign accounting:** one permanent fund per campaign; no double-counting.
10. **Privacy:** beneficiary identities/documents private; donor anonymity respected in public/member views.
11. **Authorization:** server-side role, ownership and object-level checks. UI hiding is not security.
12. **Authentication:** Phone OTP or Email + Password (POL-20) + secure HTTP-only cookie session; no JWT as primary browser session.
13. **Administrator:** exactly one active administrator in V1; no committee accounts.
14. **Audit:** protect audit history from normal application modification/deletion.
15. **No invented policy:** unresolved OTP/session/file/retention/backup/provider/receipt/hosting choices stay TBD.
16. **No fabricated content:** never invent statistics, testimonials, beneficiary stories, fund balances, logos or official brand claims.
17. **No production schema shortcuts:** migrations are reviewed and version-controlled; no production `db push`.
18. **No secrets in repository:** use Vercel environment configuration and local ignored env files.
