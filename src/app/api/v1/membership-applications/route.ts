import type { NextRequest } from "next/server";
import { z } from "zod";
import { getPrismaClient } from "@/lib/db/prisma";
import { parseAuthSecurityEnv } from "@/lib/env/server";
import { AppHttpError, errorResponse, jsonResponse } from "@/lib/http/responses";
import { REQUEST_ID_HEADER, resolveRequestId } from "@/lib/observability/request-id";
import { validateRequestOrigin } from "@/lib/security/csrf";
import { requireAuthenticatedSession } from "@/modules/auth/session-service";
import {
  listMembershipApplications,
  submitMembershipApplication,
} from "@/modules/membership/membership-service";

export const dynamic = "force-dynamic";

const submitSchema = z.object({
  applicantName: z.string().trim().min(2).max(120),
  phone: z.string().trim().min(10).max(20),
  email: z.string().trim().email().nullable().optional(),
  address: z.string().trim().max(500).nullable().optional(),
  occupation: z.string().trim().max(120).nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
});

export async function GET(request: NextRequest) {
  const requestId = resolveRequestId(request.headers.get(REQUEST_ID_HEADER));
  try {
    const env = parseAuthSecurityEnv();
    const prisma = getPrismaClient();
    const auth = await requireAuthenticatedSession(prisma, request, env, {
      requiredRole: "ADMIN",
    });
    const status = request.nextUrl.searchParams.get("status");
    const parsedStatus = status
      ? z.enum(["SUBMITTED", "APPROVED", "REJECTED"]).parse(status)
      : undefined;
    const result = await listMembershipApplications(prisma, auth, {
      status: parsedStatus,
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
    const origin = validateRequestOrigin(request, env);
    if (!origin.valid) {
      throw new AppHttpError(403, "ORIGIN_REJECTED", origin.reason);
    }

    const body = submitSchema.parse(await request.json());
    const created = await submitMembershipApplication(getPrismaClient(), {
      ...body,
      requestId,
    });
    return jsonResponse(created, requestId, 201);
  } catch (error) {
    return errorResponse(error, requestId);
  }
}
