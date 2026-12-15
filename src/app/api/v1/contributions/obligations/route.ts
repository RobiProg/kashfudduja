import type { NextRequest } from "next/server";
import { z } from "zod";
import { getPrismaClient } from "@/lib/db/prisma";
import { parseAuthSecurityEnv } from "@/lib/env/server";
import { errorResponse, jsonResponse } from "@/lib/http/responses";
import { REQUEST_ID_HEADER, resolveRequestId } from "@/lib/observability/request-id";
import { requireAuthenticatedSession } from "@/modules/auth/session-service";
import {
  generateMonthlyObligations,
  listContributionObligations,
} from "@/modules/contributions/contributions-service";

export const dynamic = "force-dynamic";

const generateSchema = z.object({
  targetYear: z.number().int().min(2020).max(2100),
  targetMonth: z.number().int().min(1).max(12),
});

export async function GET(request: NextRequest) {
  const requestId = resolveRequestId(request.headers.get(REQUEST_ID_HEADER));
  try {
    const env = parseAuthSecurityEnv();
    const prisma = getPrismaClient();
    const auth = await requireAuthenticatedSession(prisma, request, env, {
      qualifyingActivity: false,
    });
    const memberId = request.nextUrl.searchParams.get("memberId");
    const result = await listContributionObligations(prisma, auth, {
      memberId: memberId ? z.string().uuid().parse(memberId) : undefined,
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
    const body = generateSchema.parse(await request.json());
    const result = await generateMonthlyObligations(prisma, auth, {
      ...body,
      requestId,
    });
    return jsonResponse(result, requestId, 201);
  } catch (error) {
    return errorResponse(error, requestId);
  }
}
