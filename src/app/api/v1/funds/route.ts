import type { NextRequest } from "next/server";
import { z } from "zod";
import { getPrismaClient } from "@/lib/db/prisma";
import { parseAuthSecurityEnv } from "@/lib/env/server";
import { errorResponse, jsonResponse } from "@/lib/http/responses";
import { REQUEST_ID_HEADER, resolveRequestId } from "@/lib/observability/request-id";
import { requireAuthenticatedSession } from "@/modules/auth/session-service";
import { createPermanentFund, listFundsWithBalances } from "@/modules/finance/funds-service";

export const dynamic = "force-dynamic";

const createFundSchema = z.object({
  code: z.string().trim().min(2).max(32),
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(500).optional(),
  isZakat: z.boolean().optional(),
});

export async function GET(request: NextRequest) {
  const requestId = resolveRequestId(request.headers.get(REQUEST_ID_HEADER));

  try {
    const env = parseAuthSecurityEnv();
    const prisma = getPrismaClient();
    const auth = await requireAuthenticatedSession(prisma, request, env, {
      qualifyingActivity: false,
    });
    const includeInactive =
      auth.user.role === "ADMIN" && request.nextUrl.searchParams.get("includeInactive") === "1";

    const result = await listFundsWithBalances(prisma, { includeInactive });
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

    const body = createFundSchema.parse(await request.json());
    const created = await createPermanentFund(prisma, auth, { ...body, requestId });
    return jsonResponse(created, requestId, 201);
  } catch (error) {
    return errorResponse(error, requestId);
  }
}
