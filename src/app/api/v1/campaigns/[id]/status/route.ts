import type { NextRequest } from "next/server";
import { z } from "zod";
import { getPrismaClient } from "@/lib/db/prisma";
import { parseAuthSecurityEnv } from "@/lib/env/server";
import { errorResponse, jsonResponse } from "@/lib/http/responses";
import { REQUEST_ID_HEADER, resolveRequestId } from "@/lib/observability/request-id";
import { requireAuthenticatedSession } from "@/modules/auth/session-service";
import { updateCampaignStatus } from "@/modules/finance/campaigns-service";

export const dynamic = "force-dynamic";

const paramsSchema = z.object({ id: z.string().uuid() });
const statusSchema = z.object({ status: z.enum(["DRAFT", "ACTIVE", "COMPLETED", "ARCHIVED"]) });

export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const requestId = resolveRequestId(request.headers.get(REQUEST_ID_HEADER));

  try {
    const env = parseAuthSecurityEnv();
    const prisma = getPrismaClient();
    const auth = await requireAuthenticatedSession(prisma, request, env, {
      requireCsrf: true,
      requiredRole: "ADMIN",
    });

    const { id } = paramsSchema.parse(await context.params);
    const body = statusSchema.parse(await request.json());
    const updated = await updateCampaignStatus(prisma, auth, {
      campaignId: id,
      status: body.status,
      requestId,
    });
    return jsonResponse(updated, requestId, 200);
  } catch (error) {
    return errorResponse(error, requestId);
  }
}
