import "server-only";

import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import type { Prisma, PrismaClient } from "@/generated/prisma";
import { hashRateLimitIdentifier } from "@/lib/security/crypto";

export type DbClientLike = PrismaClient | Prisma.TransactionClient;

export interface RateLimitCheckInput {
  scope: string;
  identifier: string;
  hmacSecret: string;
  maxHits: number;
  windowMs: number;
  now?: Date;
}

export interface RateLimitCheckResult {
  allowed: boolean;
  hitCount: number;
  remaining: number;
  retryAfterSeconds: number;
  windowExpiresAt: Date;
}

/**
 * Extracts a normalized client IP string for rate-limit hashing.
 * Never used to bypass origin, CSRF, or authorization checks (TECH-03).
 */
export function extractClientIpForRateLimit(request: NextRequest): string {
  const forwardedFor = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const realIp = request.headers.get("x-real-ip")?.trim();
  const candidate = forwardedFor || realIp || "unknown";
  return candidate.slice(0, 64);
}

/**
 * Atomic PostgreSQL/Neon fixed-window rate limiter using `rate_limit_records` (TECH-09 Option B).
 * Uses `INSERT ... ON CONFLICT DO UPDATE` so concurrent serverless requests cannot race past limits.
 * Never stores plaintext phone numbers, IP addresses, or OTP values.
 */
export async function consumeNeonRateLimit(
  db: DbClientLike,
  input: RateLimitCheckInput,
): Promise<RateLimitCheckResult> {
  const now = input.now ?? new Date();
  const nowMs = now.getTime();
  const windowStartMs = Math.floor(nowMs / input.windowMs) * input.windowMs;
  const windowStart = new Date(windowStartMs);
  const windowExpiresAt = new Date(windowStartMs + input.windowMs);
  const identifierHash = hashRateLimitIdentifier(input.scope, input.identifier, input.hmacSecret);
  const rowId = randomUUID();

  const rows = await db.$queryRaw<
    Array<{ hit_count: number; window_expires_at: Date; blocked_until: Date | null }>
  >`
    INSERT INTO "rate_limit_records" (
      "id",
      "scope",
      "identifier_hash",
      "window_start",
      "window_expires_at",
      "hit_count",
      "created_at",
      "updated_at"
    )
    VALUES (
      ${rowId}::uuid,
      ${input.scope},
      ${identifierHash},
      ${windowStart},
      ${windowExpiresAt},
      1,
      ${now},
      ${now}
    )
    ON CONFLICT ("scope", "identifier_hash", "window_start")
    DO UPDATE SET
      "hit_count" = "rate_limit_records"."hit_count" + 1,
      "updated_at" = ${now}
    RETURNING "hit_count", "window_expires_at", "blocked_until"
  `;

  const row = rows[0];
  if (!row) {
    throw new Error("Failed to record rate limit state");
  }

  const allowed =
    row.hit_count <= input.maxHits && (!row.blocked_until || row.blocked_until <= now);
  const effectiveResetAt =
    row.blocked_until && row.blocked_until > row.window_expires_at
      ? row.blocked_until
      : row.window_expires_at;
  const retryAfterSeconds = Math.max(1, Math.ceil((effectiveResetAt.getTime() - nowMs) / 1000));

  return {
    allowed,
    hitCount: row.hit_count,
    remaining: Math.max(0, input.maxHits - row.hit_count),
    retryAfterSeconds,
    windowExpiresAt: row.window_expires_at,
  };
}

/**
 * Deletes expired rate-limit records older than the retention grace window (default: 24 hours).
 */
export async function cleanupExpiredRateLimits(
  db: DbClientLike,
  olderThan: Date = new Date(Date.now() - 24 * 60 * 60 * 1000),
): Promise<number> {
  const result = await db.rateLimitRecord.deleteMany({
    where: {
      windowExpiresAt: {
        lt: olderThan,
      },
    },
  });
  return result.count;
}
