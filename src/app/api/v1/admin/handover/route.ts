import type { NextRequest } from "next/server";
import { z } from "zod";
import { getPrismaClient } from "@/lib/db/prisma";
import { parseAuthSecurityEnv } from "@/lib/env/server";
import { errorResponse, jsonResponse } from "@/lib/http/responses";
import { REQUEST_ID_HEADER, resolveRequestId } from "@/lib/observability/request-id";
import { clearAuthCookies, resolveCookieSecurityConfig } from "@/lib/security/cookies";
import { completeStandardAdminHandover } from "@/modules/auth/handover-service";
import { requireAuthenticatedSession } from "@/modules/auth/session-service";

export const dynamic = "force-dynamic";

const handoverBodySchema = z.object({
  handoverId: z.string().uuid(),
  outgoingChallengeId: z.string().uuid(),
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

    const body = handoverBodySchema.parse(await request.json());
    const result = await completeStandardAdminHandover(prisma, auth, {
      ...body,
      requestId,
    });

    const cookieConfig = resolveCookieSecurityConfig(env);
    const response = jsonResponse(result, requestId, 200);
    clearAuthCookies(response, cookieConfig);
    return response;
  } catch (error) {
    return errorResponse(error, requestId);
  }
}
