import type { NextRequest } from "next/server";
import { z } from "zod";
import type { ExpenseStatus } from "@/generated/prisma";
import { getPrismaClient } from "@/lib/db/prisma";
import { parseAuthSecurityEnv } from "@/lib/env/server";
import { errorResponse, jsonResponse } from "@/lib/http/responses";
import { REQUEST_ID_HEADER, resolveRequestId } from "@/lib/observability/request-id";
import { requireAuthenticatedSession } from "@/modules/auth/session-service";
import { createExpense, listExpenses } from "@/modules/finance/expenses-service";

export const dynamic = "force-dynamic";

const createExpenseSchema = z.object({
  fundId: z.string().uuid(),
  campaignId: z.string().uuid().nullable().optional(),
  category: z.enum(["OPERATIONAL", "OTHER"]),
  description: z.string().trim().min(2).max(500),
  expenseDate: z.string().trim().min(10).max(10),
  amount: z.union([z.string().trim().min(1), z.number()]),
  confirmImmediately: z.boolean().optional(),
  requiresCommitteeApproval: z.boolean().optional(),
  committeeApprovalRef: z.string().trim().max(120).nullable().optional(),
  committeeApprovalDate: z.string().trim().min(10).max(10).nullable().optional(),
  approvalEvidenceFileId: z.string().uuid().nullable().optional(),
  proofFileId: z.string().uuid().nullable().optional(),
  isNegativeBalanceOverride: z.boolean().optional(),
  negativeOverrideReason: z.string().trim().max(500).nullable().optional(),
  challengeId: z.string().uuid().nullable().optional(),
});

const statusFilterSchema = z.enum(["PENDING", "CONFIRMED", "CANCELLED"]).optional();

export async function GET(request: NextRequest) {
  const requestId = resolveRequestId(request.headers.get(REQUEST_ID_HEADER));

  try {
    const env = parseAuthSecurityEnv();
    const prisma = getPrismaClient();
    const auth = await requireAuthenticatedSession(prisma, request, env, {
      qualifyingActivity: false,
    });

    const fundId = request.nextUrl.searchParams.get("fundId") ?? undefined;
    const rawStatus = request.nextUrl.searchParams.get("status") ?? undefined;
    const status = statusFilterSchema.parse(rawStatus) as ExpenseStatus | undefined;

    const result = await listExpenses(prisma, {
      viewerRole: auth.user.role,
      fundId: fundId ? z.string().uuid().parse(fundId) : undefined,
      status,
    });
    return jsonResponse(result, requestId, 200);
  } catch (error) {
    return errorResponse(error, requestId);
  }
}

export async function POST(request: NextRequest) {
  const requestId = resolveRequestId(request.headers.get(REQUEST_ID_HEADER));

  try {
    const env = parseAuthSecurityEnv();
    const prisma = getPrismaClient();
    const auth = await requireAuthenticatedSession(prisma, request, env, {
      requireCsrf: true,
      requiredRole: "ADMIN",
    });

    const body = createExpenseSchema.parse(await request.json());
    const created = await createExpense(prisma, auth, { ...body, requestId });
    return jsonResponse(created, requestId, 201);
  } catch (error) {
    return errorResponse(error, requestId);
  }
}
