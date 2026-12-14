import type { NextRequest } from "next/server";
import { z } from "zod";
import { getPrismaClient } from "@/lib/db/prisma";
import { parseAuthSecurityEnv } from "@/lib/env/server";
import { errorResponse, jsonResponse } from "@/lib/http/responses";
import { REQUEST_ID_HEADER, resolveRequestId } from "@/lib/observability/request-id";
import { requireAuthenticatedSession } from "@/modules/auth/session-service";
import { executeFundTransfer, listFundTransfers } from "@/modules/finance/transfers-service";

export const dynamic = "force-dynamic";

const createTransferSchema = z.object({
  sourceFundId: z.string().uuid(),
  destinationFundId: z.string().uuid(),
  challengeId: z.string().uuid(),
  amount: z.union([z.string().trim().min(1), z.number()]),
  transferDate: z.string().trim().min(10).max(10),
  reason: z.string().trim().min(3).max(500),
});

export async function GET(request: NextRequest) {
  const requestId = resolveRequestId(request.headers.get(REQUEST_ID_HEADER));

  try {
    const env = parseAuthSecurityEnv();
    const prisma = getPrismaClient();
    await requireAuthenticatedSession(prisma, request, env, {
      qualifyingActivity: false,
    });

    const limitParam = Number(request.nextUrl.searchParams.get("limit") ?? "50");
    const result = await listFundTransfers(prisma, Number.isFinite(limitParam) ? limitParam : 50);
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

    const body = createTransferSchema.parse(await request.json());
    const created = await executeFundTransfer(prisma, auth, { ...body, requestId });
    return jsonResponse(created, requestId, 201);
  } catch (error) {
    return errorResponse(error, requestId);
  }
}
