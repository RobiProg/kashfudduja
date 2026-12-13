import type { NextRequest } from "next/server";
import { parseAuthSecurityEnv } from "@/lib/env/server";
import { AppHttpError, errorResponse } from "@/lib/http/responses";
import { REQUEST_ID_HEADER, resolveRequestId } from "@/lib/observability/request-id";
import { validateRequestOrigin } from "@/lib/security/csrf";
import { executeEmergencyAdminRecovery } from "@/modules/auth/handover-service";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const requestId = resolveRequestId(request.headers.get(REQUEST_ID_HEADER));

  try {
    const env = parseAuthSecurityEnv();
    const originCheck = validateRequestOrigin(request, env);
    if (!originCheck.valid) {
      throw new AppHttpError(403, "FORBIDDEN_ORIGIN", originCheck.reason);
    }

    return await executeEmergencyAdminRecovery();
  } catch (error) {
    return errorResponse(error, requestId);
  }
}
