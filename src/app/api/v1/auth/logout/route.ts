import type { NextRequest } from "next/server";
import { getPrismaClient } from "@/lib/db/prisma";
import { parseAuthSecurityEnv } from "@/lib/env/server";
import { errorResponse, jsonResponse } from "@/lib/http/responses";
import { REQUEST_ID_HEADER, resolveRequestId } from "@/lib/observability/request-id";
import { clearAuthCookies, resolveCookieSecurityConfig } from "@/lib/security/cookies";
import { requireAuthenticatedSession, revokeSessionOnLogout } from "@/modules/auth/session-service";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const requestId = resolveRequestId(request.headers.get(REQUEST_ID_HEADER));

  try {
    const env = parseAuthSecurityEnv();
    const prisma = getPrismaClient();
    const auth = await requireAuthenticatedSession(prisma, request, env, {
      requireCsrf: true,
      qualifyingActivity: false,
    });

    await revokeSessionOnLogout(prisma, auth, requestId);

    const cookieConfig = resolveCookieSecurityConfig(env);
    const response = jsonResponse({ loggedOut: true }, requestId, 200);
    clearAuthCookies(response, cookieConfig);
    return response;
  } catch (error) {
    return errorResponse(error, requestId);
  }
}
