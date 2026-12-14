import type { NextRequest } from "next/server";
import { z } from "zod";
import { getPrismaClient } from "@/lib/db/prisma";
import { parseAuthSecurityEnv } from "@/lib/env/server";
import { errorResponse, jsonResponse } from "@/lib/http/responses";
import { REQUEST_ID_HEADER, resolveRequestId } from "@/lib/observability/request-id";
import { requireAuthenticatedSession } from "@/modules/auth/session-service";
import { confirmPendingExpense } from "@/modules/finance/expenses-service";

export const dynamic = "force-dynamic";

const paramsSchema = z.object({ id: z.string().uuid() });
const confirmSchema = z
  .object({
    challengeId: z.string().uuid().nullable().optional(),
    requiresCommitteeApproval: z.boolean().optional(),
    committeeApprovalRef: z.string().trim().max(120).nullable().optional(),
    committeeApprovalDate: z.string().trim().min(10).max(10).nullable().optional(),
    approvalEvidenceFileId: z.string().uuid().nullable().optional(),
    isNegativeBalanceOverride: z.boolean().optional(),
    negativeOverrideReason: z.string().trim().max(500).nullable().optional(),
  })
  .default({});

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
    const body = confirmSchema.parse(rawBody);
    const confirmed = await confirmPendingExpense(prisma, auth, {
      expenseId: id,
      ...body,
      requestId,
    });
    return jsonResponse(confirmed, requestId, 200);
  } catch (error) {
    return errorResponse(error, requestId);
  }
}
