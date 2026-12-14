import type { NextRequest } from "next/server";
import { z } from "zod";
import { getPrismaClient } from "@/lib/db/prisma";
import { parseAuthSecurityEnv } from "@/lib/env/server";
import { errorResponse, jsonResponse } from "@/lib/http/responses";
import { REQUEST_ID_HEADER, resolveRequestId } from "@/lib/observability/request-id";
import { updatePasswordCredential } from "@/modules/auth/password-service";
import { requireAuthenticatedSession } from "@/modules/auth/session-service";

export const dynamic = "force-dynamic";

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128).optional(),
  newPassword: z.string().min(10).max(128),
  email: z.string().trim().email().max(254).optional(),
});

export async function POST(request: NextRequest) {
  const requestId = resolveRequestId(request.headers.get(REQUEST_ID_HEADER));

  try {
    const env = parseAuthSecurityEnv();
    const prisma = getPrismaClient();
    const auth = await requireAuthenticatedSession(prisma, request, env, {
      requireCsrf: true,
    });

    const body = changePasswordSchema.parse(await request.json());
    const result = await updatePasswordCredential(prisma, auth, { ...body, requestId });
    return jsonResponse(result, requestId, 200);
  } catch (error) {
    return errorResponse(error, requestId);
  }
}
