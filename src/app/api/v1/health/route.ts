import { NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured, validateServerEnv } from "@/lib/env/server";
import { REQUEST_ID_HEADER, resolveRequestId } from "@/lib/observability/request-id";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const requestId = resolveRequestId(request.headers.get(REQUEST_ID_HEADER));
  const envCheck = validateServerEnv(process.env);
  const databaseConfigured = isDatabaseConfigured(process.env);

  const payload = {
    status: "ok",
    service: "kwoms",
    milestone: 0,
    appEnv: process.env.APP_ENV ?? "development",
    envValid: envCheck.valid,
    databaseConfigured,
    timestamp: new Date().toISOString(),
    requestId,
  };

  return NextResponse.json(payload, {
    status: 200,
    headers: {
      [REQUEST_ID_HEADER]: requestId,
      "cache-control": "no-store",
    },
  });
}
