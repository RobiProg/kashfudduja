# Vercel Runtime and Deployment Constraints

## Do not carry over VPS assumptions
The old SRS described Linux VPS + Nginx + process manager + a separate worker. That deployment model is superseded. The Next.js application is deployed on Vercel.

## Runtime rules
- Do not rely on a process staying alive between requests.
- Do not store durable state in module globals or in-memory maps.
- Do not rely on local function filesystem writes for permanent files.
- Do not run an in-process cron scheduler.
- Keep request handlers bounded and return promptly.
- Make webhook and payment processing idempotent because providers may retry.
- Use short database transactions; avoid holding locks while calling external APIs.
- For long-running operations, persist state and hand work to a durable provider.
- Use explicit timeouts and bounded retries for external integrations.

## Scheduled and retryable work
Contribution reminders, notification delivery, receipt/report generation and retry workflows must not depend on a continuously running worker.

Use Vercel Cron for schedule triggering where appropriate. A durable queue/job execution provider is still **TBD**. Before selecting one, evaluate:
- Vercel compatibility and execution limits
- durable persistence and retry semantics
- idempotency and deduplication support
- concurrency controls
- observability and failure/dead-letter handling
- cost at expected workload
- operational complexity

Do not pretend Vercel Cron alone is a durable queue. Cron should trigger work; durable job state and retry policy must be explicit.

## Environments
Use separate development, preview/staging and production environments. Keep database credentials, payment credentials, SMS credentials, cookie secrets and storage credentials isolated. Never put secrets in Git.

## Vercel deployment checklist
- Configure the correct production and preview environment variables.
- Confirm build and runtime Node.js versions are supported by the selected Next.js version.
- Configure allowed origins and cookie settings for production domains.
- Verify webhook URLs use production HTTPS and provider signature verification.
- Verify Cron schedules and timezone handling; reminder calculations use `Asia/Dhaka`.
- Ensure database connection pooling is compatible with Neon and Vercel concurrency.
- Test rollback and redeployment procedures.
- Confirm private object storage is not exposed through public URLs.
