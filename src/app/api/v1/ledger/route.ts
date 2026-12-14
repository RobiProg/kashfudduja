import type { NextRequest } from "next/server";
import { z } from "zod";
import { getPrismaClient } from "@/lib/db/prisma";
import { parseAuthSecurityEnv } from "@/lib/env/server";
import { errorResponse, jsonResponse } from "@/lib/http/responses";
import { REQUEST_ID_HEADER, resolveRequestId } from "@/lib/observability/request-id";
import { requireAuthenticatedSession } from "@/modules/auth/session-service";
import { listLedgerEntriesAndTransactions } from "@/modules/finance/ledger-service";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const requestId = resolveRequestId(request.headers.get(REQUEST_ID_HEADER));

  try {
    const env = parseAuthSecurityEnv();
    const prisma = getPrismaClient();
    const auth = await requireAuthenticatedSession(prisma, request, env, {
      qualifyingActivity: false,
    });

    const fundId = request.nextUrl.searchParams.get("fundId");
    const campaignId = request.nextUrl.searchParams.get("campaignId");
    const cursor = request.nextUrl.searchParams.get("cursor");
    const rawLimit = request.nextUrl.searchParams.get("limit");

    const result = await listLedgerEntriesAndTransactions(prisma, {
      viewerRole: auth.user.role,
      fundId: fundId ? z.string().uuid().parse(fundId) : undefined,
      campaignId: campaignId ? z.string().uuid().parse(campaignId) : undefined,
      cursor: cursor ? z.string().uuid().parse(cursor) : undefined,
      limit: rawLimit ? Number(rawLimit) : undefined,
    });
    return jsonResponse(result, requestId, 200);
  } catch (error) {
    return errorResponse(error, requestId);
  }
}
