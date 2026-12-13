import type { NextRequest } from "next/server";
import { getPrismaClient } from "@/lib/db/prisma";
import { parseAuthSecurityEnv } from "@/lib/env/server";
import { errorResponse, jsonResponse } from "@/lib/http/responses";
import { REQUEST_ID_HEADER, resolveRequestId } from "@/lib/observability/request-id";
import { resolveCookieSecurityConfig, setCsrfCookie } from "@/lib/security/cookies";
import { requireAuthenticatedSession } from "@/modules/auth/session-service";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const requestId = resolveRequestId(request.headers.get(REQUEST_ID_HEADER));

  try {
    const env = parseAuthSecurityEnv();
    const prisma = getPrismaClient();
    const passiveParam = request.nextUrl.searchParams.get("passive");
    const isPassive = passiveParam === "1" || passiveParam === "true";

    const auth = await requireAuthenticatedSession(prisma, request, env, {
      qualifyingActivity: !isPassive,
    });
    const cookieConfig = resolveCookieSecurityConfig(env);

    const response = jsonResponse(
      {
        user: {
          id: auth.user.id,
          fullName: auth.user.fullName,
          role: auth.user.role,
        },
        session: auth.session,
        csrfToken: auth.signedCsrfToken,
      },
      requestId,
      200,
    );

    setCsrfCookie(response, auth.signedCsrfToken, auth.session.absoluteExpiresAt, cookieConfig);
    return response;
  } catch (error) {
    return errorResponse(error, requestId);
  }
}
