import type { NextRequest } from "next/server";
import { z } from "zod";
import { getPrismaClient } from "@/lib/db/prisma";
import { parseAuthSecurityEnv } from "@/lib/env/server";
import { errorResponse, jsonResponse } from "@/lib/http/responses";
import { REQUEST_ID_HEADER, resolveRequestId } from "@/lib/observability/request-id";
import { requireAuthenticatedSession } from "@/modules/auth/session-service";
import {
  createManualReconciliation,
  listReconciliationsForAdmin,
} from "@/modules/finance/reconciliations-service";

export const dynamic = "force-dynamic";

const createReconciliationSchema = z.object({
  periodStart: z.string().trim().min(10).max(10),
  periodEnd: z.string().trim().min(10).max(10),
  accountChannel: z.string().trim().min(2).max(120),
  fundId: z.string().uuid().nullable().optional(),
  statementBalance: z.union([z.string().trim().min(1), z.number()]),
  status: z.enum(["MATCHED", "DISCREPANCY", "RESOLVED"]).optional(),
  notes: z.string().trim().max(500).nullable().optional(),
  evidenceFileId: z.string().uuid().nullable().optional(),
});

export async function GET(request: NextRequest) {
  const requestId = resolveRequestId(request.headers.get(REQUEST_ID_HEADER));

  try {
    const env = parseAuthSecurityEnv();
    const prisma = getPrismaClient();
    const auth = await requireAuthenticatedSession(prisma, request, env, {
      qualifyingActivity: false,
      requiredRole: "ADMIN",
    });

    const result = await listReconciliationsForAdmin(prisma, auth);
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

    const body = createReconciliationSchema.parse(await request.json());
    const created = await createManualReconciliation(prisma, auth, { ...body, requestId });
    return jsonResponse(created, requestId, 201);
  } catch (error) {
    return errorResponse(error, requestId);
  }
}
