import type { NextRequest } from "next/server";
import { z } from "zod";
import { OtpPurpose, SensitiveActionKey } from "@/generated/prisma";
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
import { verifyOtpChallenge } from "@/modules/auth/otp-service";
import { requireAuthenticatedSession } from "@/modules/auth/session-service";

export const dynamic = "force-dynamic";

const verifyOtpBodySchema = z.object({
  purpose: z.nativeEnum(OtpPurpose),
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "OTP code must be 6 digits"),
  phone: z.string().trim().min(6).max(32).optional(),
  challengeId: z.string().uuid().optional(),
  sensitiveAction: z.nativeEnum(SensitiveActionKey).optional(),
});

export async function POST(request: NextRequest) {
  const requestId = resolveRequestId(request.headers.get(REQUEST_ID_HEADER));

  try {
    const env = parseAuthSecurityEnv();
    const originCheck = validateRequestOrigin(request, env);
    if (!originCheck.valid) {
      throw new AppHttpError(403, "FORBIDDEN_ORIGIN", originCheck.reason);
    }

    const body = verifyOtpBodySchema.parse(await request.json());
    const prisma = getPrismaClient();
    const clientIp = extractClientIpForRateLimit(request);

    const auth =
      body.purpose === "LOGIN"
        ? undefined
        : await requireAuthenticatedSession(prisma, request, env, {
            requireCsrf: true,
            ...(body.purpose === "ADMIN_HANDOVER" ? {} : { requiredRole: "ADMIN" }),
          });

    const outcome = await verifyOtpChallenge(prisma, env, {
      purpose: body.purpose,
      code: body.code,
      phone: body.phone,
      challengeId: body.challengeId,
      sensitiveAction: body.sensitiveAction,
      clientIp,
      userAgent: request.headers.get("user-agent"),
      requestId,
      auth,
    });

    if (outcome.kind === "LOGIN") {
      const cookieConfig = resolveCookieSecurityConfig(env);
      const response = jsonResponse(
        {
          authenticated: true,
          user: outcome.user,
          session: outcome.session,
          csrfToken: outcome.signedCsrfToken,
        },
        requestId,
        200,
      );
      setSessionCookie(
        response,
        outcome.rawSessionToken,
        outcome.session.absoluteExpiresAt,
        cookieConfig,
      );
      setCsrfCookie(
        response,
        outcome.signedCsrfToken,
        outcome.session.absoluteExpiresAt,
        cookieConfig,
      );
      return response;
    }

    return jsonResponse(
      {
        verified: true,
        challengeId: outcome.challengeId,
        purpose: outcome.purpose,
        sensitiveAction: outcome.sensitiveAction,
        verifiedAt: outcome.verifiedAt,
        expiresAt: outcome.expiresAt,
      },
      requestId,
      200,
    );
  } catch (error) {
    return errorResponse(error, requestId);
  }
}
