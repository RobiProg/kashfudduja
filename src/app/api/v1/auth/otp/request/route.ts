import type { NextRequest } from "next/server";
import { z } from "zod";
import { OtpPurpose, SensitiveActionKey } from "@/generated/prisma";
import { getPrismaClient } from "@/lib/db/prisma";
import { parseAuthSecurityEnv } from "@/lib/env/server";
import { AppHttpError, errorResponse, jsonResponse } from "@/lib/http/responses";
import { REQUEST_ID_HEADER, resolveRequestId } from "@/lib/observability/request-id";
import { validateRequestOrigin } from "@/lib/security/csrf";
import { extractClientIpForRateLimit } from "@/lib/security/rate-limit";
import { requestOtpChallenge } from "@/modules/auth/otp-service";
import { requireAuthenticatedSession } from "@/modules/auth/session-service";
import { createSmsProvider } from "@/modules/notifications/sms-provider";

export const dynamic = "force-dynamic";

const requestOtpBodySchema = z.object({
  purpose: z.nativeEnum(OtpPurpose),
  phone: z.string().trim().min(6).max(32).optional(),
  sensitiveAction: z.nativeEnum(SensitiveActionKey).optional(),
  actionResourceId: z.string().trim().min(1).max(128).optional(),
});

export async function POST(request: NextRequest) {
  const requestId = resolveRequestId(request.headers.get(REQUEST_ID_HEADER));

  try {
    const env = parseAuthSecurityEnv();
    const originCheck = validateRequestOrigin(request, env);
    if (!originCheck.valid) {
      throw new AppHttpError(403, "FORBIDDEN_ORIGIN", originCheck.reason);
    }

    const body = requestOtpBodySchema.parse(await request.json());
    const prisma = getPrismaClient();
    const smsProvider = createSmsProvider(env);
    const clientIp = extractClientIpForRateLimit(request);

    const auth =
      body.purpose === "LOGIN"
        ? undefined
        : await requireAuthenticatedSession(prisma, request, env, {
            requireCsrf: true,
            ...(body.purpose === "ADMIN_HANDOVER" ? {} : { requiredRole: "ADMIN" }),
          });

    const result = await requestOtpChallenge(prisma, env, smsProvider, {
      purpose: body.purpose,
      phone: body.phone,
      sensitiveAction: body.sensitiveAction,
      actionResourceId: body.actionResourceId,
      clientIp,
      requestId,
      auth,
    });

    return jsonResponse(result, requestId, 200);
  } catch (error) {
    return errorResponse(error, requestId);
  }
}
