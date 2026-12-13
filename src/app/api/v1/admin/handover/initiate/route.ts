import type { NextRequest } from "next/server";
import { z } from "zod";
import { getPrismaClient } from "@/lib/db/prisma";
import { parseAuthSecurityEnv } from "@/lib/env/server";
import { errorResponse, jsonResponse } from "@/lib/http/responses";
import { REQUEST_ID_HEADER, resolveRequestId } from "@/lib/observability/request-id";
import { initiateStandardAdminHandover } from "@/modules/auth/handover-service";
import { requireAuthenticatedSession } from "@/modules/auth/session-service";

export const dynamic = "force-dynamic";

const initiateBodySchema = z.object({
  toAdminUserId: z.string().uuid(),
  outgoingChallengeId: z.string().uuid(),
  reason: z.string().trim().min(5).max(500),
  evidenceFileId: z.string().uuid().optional(),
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

    const body = initiateBodySchema.parse(await request.json());
    const result = await initiateStandardAdminHandover(prisma, auth, {
      ...body,
      requestId,
    });

    return jsonResponse(result, requestId, 200);
  } catch (error) {
    return errorResponse(error, requestId);
  }
}
