import type { NextRequest } from "next/server";
import { z } from "zod";
import { getPrismaClient } from "@/lib/db/prisma";
import { parseAuthSecurityEnv } from "@/lib/env/server";
import { errorResponse, jsonResponse } from "@/lib/http/responses";
import { REQUEST_ID_HEADER, resolveRequestId } from "@/lib/observability/request-id";
import { requireAuthenticatedSession } from "@/modules/auth/session-service";
import { cancelPendingExpense } from "@/modules/finance/expenses-service";

export const dynamic = "force-dynamic";

const paramsSchema = z.object({ id: z.string().uuid() });
const cancelSchema = z.object({
  reason: z.string().trim().min(3).max(300).default("Cancelled pending expense"),
});

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const requestId = resolveRequestId(request.headers.get(REQUEST_ID_HEADER));

  try {
    const env = parseAuthSecurityEnv();
    const prisma = getPrismaClient();
    const auth = await requireAuthenticatedSession(prisma, request, env, {
      requireCsrf: true,
      requiredRole: "ADMIN",
    });

    const { id } = paramsSchema.parse(await context.params);
    const rawBody = await request.json().catch(() => ({}));
    const body = cancelSchema.parse(rawBody);
    const cancelled = await cancelPendingExpense(prisma, auth, {
      expenseId: id,
      reason: body.reason,
      requestId,
    });
    return jsonResponse(cancelled, requestId, 200);
  } catch (error) {
    return errorResponse(error, requestId);
  }
}
