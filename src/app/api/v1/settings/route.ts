import type { NextRequest } from "next/server";
import { z } from "zod";
import { getPrismaClient } from "@/lib/db/prisma";
import { parseAuthSecurityEnv } from "@/lib/env/server";
import { errorResponse, jsonResponse } from "@/lib/http/responses";
import { REQUEST_ID_HEADER, resolveRequestId } from "@/lib/observability/request-id";
import { requireAuthenticatedSession } from "@/modules/auth/session-service";
import {
  listSettingsForAdmin,
  updateSmsSettingsForAdmin,
} from "@/modules/settings/settings-service";

export const dynamic = "force-dynamic";

const patchSmsSettingsSchema = z.object({
  challengeId: z.string().uuid(),
  providerMode: z.enum(["sandbox", "disabled"]),
  senderIdConfigured: z.boolean().optional(),
  notes: z.string().trim().max(300).optional(),
  changeReason: z.string().trim().min(3).max(300),
});

export async function GET(request: NextRequest) {
  const requestId = resolveRequestId(request.headers.get(REQUEST_ID_HEADER));

  try {
    const env = parseAuthSecurityEnv();
    const prisma = getPrismaClient();
    const auth = await requireAuthenticatedSession(prisma, request, env, {
      requiredRole: "ADMIN",
    });

    const result = await listSettingsForAdmin(prisma, auth.user, env);
    return jsonResponse(result, requestId, 200);
  } catch (error) {
    return errorResponse(error, requestId);
  }
}

export async function PATCH(request: NextRequest) {
  const requestId = resolveRequestId(request.headers.get(REQUEST_ID_HEADER));

  try {
    const env = parseAuthSecurityEnv();
    const prisma = getPrismaClient();
    const auth = await requireAuthenticatedSession(prisma, request, env, {
      requireCsrf: true,
      requiredRole: "ADMIN",
    });

    const body = patchSmsSettingsSchema.parse(await request.json());
    const result = await updateSmsSettingsForAdmin(prisma, env, auth.user, auth.session.id, {
      ...body,
      requestId,
    });

    return jsonResponse(result, requestId, 200);
  } catch (error) {
    return errorResponse(error, requestId);
  }
}
