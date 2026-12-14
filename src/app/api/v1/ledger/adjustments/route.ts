import type { NextRequest } from "next/server";
import { z } from "zod";
import { getPrismaClient } from "@/lib/db/prisma";
import { parseAuthSecurityEnv } from "@/lib/env/server";
import { errorResponse, jsonResponse } from "@/lib/http/responses";
import { REQUEST_ID_HEADER, resolveRequestId } from "@/lib/observability/request-id";
import { requireAuthenticatedSession } from "@/modules/auth/session-service";
import { createLedgerAdjustment } from "@/modules/finance/ledger-service";

export const dynamic = "force-dynamic";

const createAdjustmentSchema = z.object({
  fundId: z.string().uuid(),
  campaignId: z.string().uuid().nullable().optional(),
  direction: z.enum(["CREDIT", "DEBIT"]),
  amount: z.union([z.string().trim().min(1), z.number()]),
  reason: z.string().trim().min(3).max(500),
  adjustmentDate: z.string().trim().min(10).max(10),
  reversesTransactionId: z.string().uuid().nullable().optional(),
  evidenceFileId: z.string().uuid().nullable().optional(),
  challengeId: z.string().uuid(),
});

export async function POST(request: NextRequest) {
  const requestId = resolveRequestId(request.headers.get(REQUEST_ID_HEADER));

  try {
    const env = parseAuthSecurityEnv();
    const prisma = getPrismaClient();
    const auth = await requireAuthenticatedSession(prisma, request, env, {
      requireCsrf: true,
      requiredRole: "ADMIN",
    });

    const body = createAdjustmentSchema.parse(await request.json());
    const created = await createLedgerAdjustment(prisma, auth, { ...body, requestId });
    return jsonResponse(created, requestId, 201);
  } catch (error) {
    return errorResponse(error, requestId);
  }
}
