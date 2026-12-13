import type { NextRequest } from "next/server";
import { z } from "zod";
import { getPrismaClient } from "@/lib/db/prisma";
import { parseAuthSecurityEnv } from "@/lib/env/server";
import { errorResponse, jsonResponse } from "@/lib/http/responses";
import { REQUEST_ID_HEADER, resolveRequestId } from "@/lib/observability/request-id";
import { exportAuditLogsForAdmin } from "@/modules/audit/audit-service";
import { consumeActionBoundFreshOtp } from "@/modules/auth/fresh-otp-guard";
import { requireAuthenticatedSession } from "@/modules/auth/session-service";

export const dynamic = "force-dynamic";

const exportBodySchema = z.object({
  challengeId: z.string().uuid(),
  action: z.string().trim().min(1).max(128).optional(),
  entityType: z.string().trim().min(1).max(128).optional(),
  limit: z.number().int().min(1).max(2000).optional(),
});

export async function POST(request: NextRequest) {
  const requestId = resolveRequestId(request.headers.get(REQUEST_ID_HEADER));

  try {
    const env = parseAuthSecurityEnv();
    const prisma = getPrismaClient();
    const auth = await requireAuthenticatedSession(prisma, request, env, {
      requireCsrf: true,
      requiredRole: "ADMIN",
    });

    const body = exportBodySchema.parse(await request.json());

    const result = await prisma.$transaction(async (tx) => {
      await consumeActionBoundFreshOtp(tx, {
        userId: auth.user.id,
        sessionId: auth.session.id,
        challengeId: body.challengeId,
        sensitiveAction: "AUDIT_LOG_EXPORT",
      });

      return exportAuditLogsForAdmin(tx, auth.user, requestId, {
        action: body.action,
        entityType: body.entityType,
        limit: body.limit,
      });
    });

    return jsonResponse(result, requestId, 200);
  } catch (error) {
    return errorResponse(error, requestId);
  }
}
