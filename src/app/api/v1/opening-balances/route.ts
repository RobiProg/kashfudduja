import type { NextRequest } from "next/server";
import { z } from "zod";
import { getPrismaClient } from "@/lib/db/prisma";
import { parseAuthSecurityEnv } from "@/lib/env/server";
import { errorResponse, jsonResponse } from "@/lib/http/responses";
import { REQUEST_ID_HEADER, resolveRequestId } from "@/lib/observability/request-id";
import { requireAuthenticatedSession } from "@/modules/auth/session-service";
import { recordFundOpeningBalance } from "@/modules/finance/funds-service";

export const dynamic = "force-dynamic";

const createOpeningBalanceSchema = z.object({
  fundId: z.string().uuid(),
  challengeId: z.string().uuid(),
  amount: z.union([z.string().trim().min(1), z.number()]),
  effectiveDate: z.string().trim().min(10).max(10),
  note: z.string().trim().min(2).max(500),
  evidenceFileId: z.string().uuid().optional(),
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

    const body = createOpeningBalanceSchema.parse(await request.json());
    const created = await recordFundOpeningBalance(prisma, auth, {
      ...body,
      requestId,
    });
    return jsonResponse(created, requestId, 201);
  } catch (error) {
    return errorResponse(error, requestId);
  }
}
