import { timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { getPrismaClient } from "@/lib/db/prisma";
import { parseAuthSecurityEnv } from "@/lib/env/server";
import { AppHttpError, errorResponse, jsonResponse } from "@/lib/http/responses";
import { REQUEST_ID_HEADER, resolveRequestId } from "@/lib/observability/request-id";
import { cleanupExpiredRateLimits } from "@/lib/security/rate-limit";
import { recordAuditEvent } from "@/modules/audit/audit-service";
import { requireAuthenticatedSession } from "@/modules/auth/session-service";

export const dynamic = "force-dynamic";

function verifyCronBearer(request: NextRequest, cronSecret?: string): boolean {
  if (!cronSecret) {
    return false;
  }
  const authHeader = request.headers.get("authorization")?.trim() ?? "";
  if (!authHeader.startsWith("Bearer ")) {
    return false;
  }
  const candidate = Buffer.from(authHeader.slice("Bearer ".length), "utf8");
  const expected = Buffer.from(cronSecret, "utf8");
  return candidate.length === expected.length && timingSafeEqual(candidate, expected);
}

/**
 * Purges expired `rate_limit_records` older than 24h (TECH-09 Option B).
 * Accepts either a Vercel Cron `Authorization: Bearer <CRON_SECRET>` header or an active
 * authenticated `ADMIN` session with CSRF validation.
 */
export async function POST(request: NextRequest) {
  const requestId = resolveRequestId(request.headers.get(REQUEST_ID_HEADER));

  try {
    const env = parseAuthSecurityEnv();
    const prisma = getPrismaClient();

    const isCron = verifyCronBearer(request, env.cronSecret);
    let actorUserId: string | null = null;
    let actorRoleSnapshot: string | null = "SYSTEM_CRON";

    if (!isCron) {
      if (request.headers.get("authorization")) {
        throw new AppHttpError(401, "UNAUTHORIZED", "Invalid cron authorization token");
      }
      const auth = await requireAuthenticatedSession(prisma, request, env, {
        requireCsrf: true,
        requiredRole: "ADMIN",
      });
      actorUserId = auth.user.id;
      actorRoleSnapshot = auth.user.role;
    }

    const deletedCount = await cleanupExpiredRateLimits(prisma);

    await recordAuditEvent(prisma, {
      actorUserId,
      actorRoleSnapshot,
      action: "RATE_LIMIT_RECORDS_CLEANED",
      entityType: "RateLimitRecord",
      requestId,
      metadata: { deletedCount },
    });

    return jsonResponse({ deletedCount }, requestId, 200);
  } catch (error) {
    return errorResponse(error, requestId);
  }
}
