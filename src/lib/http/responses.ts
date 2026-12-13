import "server-only";

import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { REQUEST_ID_HEADER } from "@/lib/observability/request-id";

export class AppHttpError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly retryAfterSeconds?: number;

  constructor(status: number, code: string, message: string, retryAfterSeconds?: number) {
    super(message);
    this.name = "AppHttpError";
    this.status = status;
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export function jsonResponse<T>(
  data: T,
  requestId: string,
  status = 200,
  extraHeaders?: Record<string, string>,
): NextResponse<T> {
  return NextResponse.json(data, {
    status,
    headers: {
      [REQUEST_ID_HEADER]: requestId,
      "cache-control": "no-store",
      ...extraHeaders,
    },
  });
}

export function errorResponse(error: unknown, requestId: string): NextResponse {
  if (error instanceof AppHttpError) {
    const headers: Record<string, string> = {
      [REQUEST_ID_HEADER]: requestId,
      "cache-control": "no-store",
    };
    if (error.retryAfterSeconds !== undefined) {
      headers["retry-after"] = String(Math.max(1, Math.ceil(error.retryAfterSeconds)));
    }

    return NextResponse.json(
      {
        error: {
          code: error.code,
          message: error.message,
          requestId,
        },
      },
      { status: error.status, headers },
    );
  }

  if (error instanceof ZodError) {
    return NextResponse.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: "Invalid request payload",
          details: error.issues.map((issue) => ({
            path: issue.path.join("."),
            message: issue.message,
          })),
          requestId,
        },
      },
      {
        status: 400,
        headers: {
          [REQUEST_ID_HEADER]: requestId,
          "cache-control": "no-store",
        },
      },
    );
  }

  return NextResponse.json(
    {
      error: {
        code: "INTERNAL_SERVER_ERROR",
        message: "An unexpected server error occurred",
        requestId,
      },
    },
    {
      status: 500,
      headers: {
        [REQUEST_ID_HEADER]: requestId,
        "cache-control": "no-store",
      },
    },
  );
}
