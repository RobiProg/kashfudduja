import type { NextRequest } from "next/server";
import { z } from "zod";
import { getPrismaClient } from "@/lib/db/prisma";
import { parseAuthSecurityEnv } from "@/lib/env/server";
import { AppHttpError, errorResponse, jsonResponse } from "@/lib/http/responses";
import { REQUEST_ID_HEADER, resolveRequestId } from "@/lib/observability/request-id";
import {
  resolveCookieSecurityConfig,
  setCsrfCookie,
  setSessionCookie,
} from "@/lib/security/cookies";
import { validateRequestOrigin } from "@/lib/security/csrf";
import { extractClientIpForRateLimit } from "@/lib/security/rate-limit";
import { loginWithEmailPassword } from "@/modules/auth/password-service";

export const dynamic = "force-dynamic";

const loginPasswordSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(128),
});

export async function POST(request: NextRequest) {
  const requestId = resolveRequestId(request.headers.get(REQUEST_ID_HEADER));

  try {
    const env = parseAuthSecurityEnv();
    const originCheck = validateRequestOrigin(request, env);
    if (!originCheck.valid) {
      throw new AppHttpError(403, "FORBIDDEN_ORIGIN", originCheck.reason);
    }

    const body = loginPasswordSchema.parse(await request.json());
    const prisma = getPrismaClient();
    const clientIp = extractClientIpForRateLimit(request);

    const { sessionResult, user } = await loginWithEmailPassword(prisma, env, {
      email: body.email,
      password: body.password,
      clientIp,
      userAgent: request.headers.get("user-agent"),
      requestId,
    });

    const cookieConfig = resolveCookieSecurityConfig(env);
    const response = jsonResponse(
      {
        authenticated: true,
        user,
        session: {
          id: sessionResult.session.id,
          idleExpiresAt: sessionResult.session.idleExpiresAt,
          absoluteExpiresAt: sessionResult.session.absoluteExpiresAt,
        },
        csrfToken: sessionResult.signedCsrfToken,
      },
      requestId,
      200,
    );

    setSessionCookie(
      response,
      sessionResult.rawToken,
      sessionResult.session.absoluteExpiresAt,
      cookieConfig,
    );
    setCsrfCookie(
      response,
      sessionResult.signedCsrfToken,
      sessionResult.session.absoluteExpiresAt,
      cookieConfig,
    );
    return response;
  } catch (error) {
    return errorResponse(error, requestId);
  }
}
