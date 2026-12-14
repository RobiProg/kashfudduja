import type { NextRequest } from "next/server";
import { z } from "zod";
import { getPrismaClient } from "@/lib/db/prisma";
import { parseAuthSecurityEnv } from "@/lib/env/server";
import { errorResponse, jsonResponse } from "@/lib/http/responses";
import { REQUEST_ID_HEADER, resolveRequestId } from "@/lib/observability/request-id";
import { requireAuthenticatedSession } from "@/modules/auth/session-service";
import {
  getContributionConfigForAdmin,
  updateContributionConfigForAdmin,
} from "@/modules/settings/settings-service";

export const dynamic = "force-dynamic";

const patchSchema = z.object({
  challengeId: z.string().uuid(),
  designatedFundId: z.string().uuid(),
  monthlyRate: z.union([z.string().trim().min(1), z.number()]),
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
    const result = await getContributionConfigForAdmin(prisma, auth.user);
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
    const body = patchSchema.parse(await request.json());
    const result = await updateContributionConfigForAdmin(prisma, auth.user, auth.session.id, {
      ...body,
      requestId,
    });
    return jsonResponse(result, requestId, 200);
  } catch (error) {
    return errorResponse(error, requestId);
  }
}
