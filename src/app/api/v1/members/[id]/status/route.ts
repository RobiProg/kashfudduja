import type { NextRequest } from "next/server";
import { z } from "zod";
import { getPrismaClient } from "@/lib/db/prisma";
import { parseAuthSecurityEnv } from "@/lib/env/server";
import { errorResponse, jsonResponse } from "@/lib/http/responses";
import { REQUEST_ID_HEADER, resolveRequestId } from "@/lib/observability/request-id";
import { requireAuthenticatedSession } from "@/modules/auth/session-service";
import { updateMemberStatus } from "@/modules/membership/membership-service";

export const dynamic = "force-dynamic";

const updateStatusSchema = z.object({
  status: z.enum(["ACTIVE", "INACTIVE", "LEFT"]),
});

export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const requestId = resolveRequestId(request.headers.get(REQUEST_ID_HEADER));

  try {
    const env = parseAuthSecurityEnv();
    const prisma = getPrismaClient();
    const auth = await requireAuthenticatedSession(prisma, request, env, {
      requireCsrf: true,
      requiredRole: "ADMIN",
    });
    const body = updateStatusSchema.parse(await request.json());
    const { id } = await context.params;
    const result = await updateMemberStatus(prisma, auth, {
      memberId: z.string().uuid().parse(id),
      ...body,
      requestId,
    });
    return jsonResponse(result, requestId, 200);
  } catch (error) {
    return errorResponse(error, requestId);
  }
}
