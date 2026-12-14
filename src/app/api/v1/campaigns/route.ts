import type { NextRequest } from "next/server";
import { z } from "zod";
import type { CampaignStatus } from "@/generated/prisma";
import { getPrismaClient } from "@/lib/db/prisma";
import { parseAuthSecurityEnv } from "@/lib/env/server";
import { AppHttpError, errorResponse, jsonResponse } from "@/lib/http/responses";
import { REQUEST_ID_HEADER, resolveRequestId } from "@/lib/observability/request-id";
import { resolveCookieSecurityConfig } from "@/lib/security/cookies";
import { requireAuthenticatedSession } from "@/modules/auth/session-service";
import { createCampaign, listCampaignsWithSummary } from "@/modules/finance/campaigns-service";

export const dynamic = "force-dynamic";

const createCampaignSchema = z.object({
  slug: z.string().trim().min(3).max(80),
  title: z.string().trim().min(2).max(150),
  description: z.string().trim().min(2).max(2000),
  fundId: z.string().uuid(),
  targetAmount: z.union([z.string().trim(), z.number()]).nullable().optional(),
  startsAt: z.string().trim().nullable().optional(),
  endsAt: z.string().trim().nullable().optional(),
  status: z.enum(["DRAFT", "ACTIVE"]).optional(),
});

const statusFilterSchema = z.enum(["DRAFT", "ACTIVE", "COMPLETED", "ARCHIVED"]).optional();

export async function GET(request: NextRequest) {
  const requestId = resolveRequestId(request.headers.get(REQUEST_ID_HEADER));

  try {
    const env = parseAuthSecurityEnv();
    const prisma = getPrismaClient();
    const cookies = resolveCookieSecurityConfig(env);

    let viewerRole: "PUBLIC" | "MEMBER" | "ADMIN" = "PUBLIC";
    if (request.cookies.get(cookies.sessionCookieName)?.value) {
      try {
        const auth = await requireAuthenticatedSession(prisma, request, env, {
          qualifyingActivity: false,
        });
        viewerRole = auth.user.role;
      } catch (err) {
        if (!(err instanceof AppHttpError && err.status === 401)) {
          throw err;
        }
      }
    }

    const rawStatus = request.nextUrl.searchParams.get("status") ?? undefined;
    const status = statusFilterSchema.parse(rawStatus) as CampaignStatus | undefined;

    const result = await listCampaignsWithSummary(prisma, { viewerRole, status });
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

    const body = createCampaignSchema.parse(await request.json());
    const created = await createCampaign(prisma, auth, { ...body, requestId });
    return jsonResponse(created, requestId, 201);
  } catch (error) {
    return errorResponse(error, requestId);
  }
}
