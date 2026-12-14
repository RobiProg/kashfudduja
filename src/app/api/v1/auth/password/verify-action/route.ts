import type { NextRequest } from "next/server";
import { z } from "zod";
import { SensitiveActionKey } from "@/generated/prisma";
import { getPrismaClient } from "@/lib/db/prisma";
import { parseAuthSecurityEnv } from "@/lib/env/server";
import { errorResponse, jsonResponse } from "@/lib/http/responses";
import { REQUEST_ID_HEADER, resolveRequestId } from "@/lib/observability/request-id";
import { extractClientIpForRateLimit } from "@/lib/security/rate-limit";
import { verifyPasswordForSensitiveAction } from "@/modules/auth/password-service";
import { requireAuthenticatedSession } from "@/modules/auth/session-service";

export const dynamic = "force-dynamic";

const verifyActionSchema = z.object({
  password: z.string().min(1).max(128),
  sensitiveAction: z.nativeEnum(SensitiveActionKey),
  actionResourceId: z.string().uuid().optional(),
});

export async function POST(request: NextRequest) {
  const requestId = resolveRequestId(request.headers.get(REQUEST_ID_HEADER));

  try {
    const env = parseAuthSecurityEnv();
    const prisma = getPrismaClient();
    const auth = await requireAuthenticatedSession(prisma, request, env, {
      requireCsrf: true,
    });

    const body = verifyActionSchema.parse(await request.json());
    const result = await verifyPasswordForSensitiveAction(prisma, env, auth, {
      ...body,
      clientIp: extractClientIpForRateLimit(request),
      requestId,
    });
    return jsonResponse(result, requestId, 200);
  } catch (error) {
    return errorResponse(error, requestId);
  }
}
