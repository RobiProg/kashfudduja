import type { NextRequest } from "next/server";
import { z } from "zod";
import { getPrismaClient } from "@/lib/db/prisma";
import { parseAuthSecurityEnv } from "@/lib/env/server";
import { errorResponse, jsonResponse } from "@/lib/http/responses";
import { REQUEST_ID_HEADER, resolveRequestId } from "@/lib/observability/request-id";
import { requireAuthenticatedSession } from "@/modules/auth/session-service";
import {
  listContributionPayments,
  recordContributionPayment,
} from "@/modules/contributions/contributions-service";

export const dynamic = "force-dynamic";

const targetSchema = z.object({
  targetYear: z.number().int().min(2020).max(2100),
  targetMonth: z.number().int().min(1).max(12),
  priorityOrder: z.number().int().min(1),
});

const recordSchema = z.object({
  memberId: z.string().uuid().optional(),
  method: z.enum(["CASH", "BANK_TRANSFER", "MFS_OFFLINE"]),
  amount: z.union([z.string().trim().min(1), z.number()]),
  offlineReference: z.string().trim().max(120).nullable().optional(),
  proofFileId: z.string().uuid().nullable().optional(),
  targets: z.array(targetSchema).max(24).optional(),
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
    const result = await listContributionPayments(prisma, auth, {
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
    });
    const body = recordSchema.parse(await request.json());
    const result = await recordContributionPayment(prisma, auth, {
      ...body,
      requestId,
    });
    return jsonResponse(result, requestId, 201);
  } catch (error) {
    return errorResponse(error, requestId);
  }
}
