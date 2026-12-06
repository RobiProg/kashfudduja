# Server-Only Domain Modules (Milestone 0 Scaffold)

Per `docs/ARCHITECTURE.md`, domain business rules and authorization live exclusively in server-only TypeScript modules under `src/modules/`.

Planned domain boundaries (to be implemented only after Data Model Review and owner policy sign-off):

- `auth/` — OTP challenges, HTTP-only cookie sessions, CSRF, fresh-OTP gates
- `membership/` — applications, member profiles, membership IDs, lifecycle statuses
- `contributions/` — monthly obligations, partial/advance allocations, advance credits
- `donations/` — internal donor records, public anonymity, online/offline donations
- `payments/` — provider adapters, server-side verification, idempotency
- `refunds/` — committee-approved partial/full refunds
- `finance/` — funds, campaigns, ledger transactions/entries, expenses, transfers, reconciliation
- `beneficiaries/` — private profiles, assistance records, restricted documents/media
- `content/` — activities, gallery, announcements
- `notifications/` — in-app notifications, SMS delivery records, reminder scheduling
- `reports/` — ledger-derived reports, receipts, member privacy filters
- `audit/` — immutable audit event recording and admin-only viewing/export
- `settings/` — effective-dated system configuration
