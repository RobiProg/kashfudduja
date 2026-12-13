import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

/**
 * Complementary coarse edge-level IP burst guard (`TECH-09` Option B).
 *
 * Authoritative durable rate-limiting remains in PostgreSQL/Neon (`rate_limit_records`)
 * via `consumeNeonRateLimit` (`src/lib/security/rate-limit.ts`). This proxy provides a
 * stateless-friendly, per-edge-isolate burst shield on `/api/v1/auth/*` before hitting Neon
 * and ensures every `/api/v1/*` request carries a correlation request ID (`NFR-6-02`).
 * Pair with Vercel Firewall / WAF IP rate-limiting rules in preview and production.
 */

const EDGE_AUTH_WINDOW_MS = 60_000;
const EDGE_AUTH_MAX_REQUESTS = 40;
const EDGE_BUCKET_MAX_KEYS = 2_000;

const edgeIpHits = new Map<string, { count: number; resetAt: number }>();

function extractEdgeIp(request: NextRequest): string {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const realIp = request.headers.get("x-real-ip")?.trim();
  return (forwarded || realIp || "unknown").slice(0, 64);
}

function checkCoarseEdgeBurst(
  ip: string,
  nowMs: number,
): { allowed: boolean; retryAfterSeconds: number } {
  if (edgeIpHits.size > EDGE_BUCKET_MAX_KEYS) {
    for (const [key, entry] of edgeIpHits.entries()) {
      if (entry.resetAt <= nowMs) {
        edgeIpHits.delete(key);
      }
    }
    if (edgeIpHits.size > EDGE_BUCKET_MAX_KEYS) {
      edgeIpHits.clear();
    }
  }

  const current = edgeIpHits.get(ip);
  if (!current || current.resetAt <= nowMs) {
    edgeIpHits.set(ip, { count: 1, resetAt: nowMs + EDGE_AUTH_WINDOW_MS });
    return { allowed: true, retryAfterSeconds: 0 };
  }

  current.count += 1;
  if (current.count > EDGE_AUTH_MAX_REQUESTS) {
    const retryAfterSeconds = Math.max(1, Math.ceil((current.resetAt - nowMs) / 1000));
    return { allowed: false, retryAfterSeconds };
  }

  return { allowed: true, retryAfterSeconds: 0 };
}

export function proxy(request: NextRequest) {
  const incomingId = request.headers.get("x-request-id")?.trim();
  const requestId =
    incomingId && /^[a-zA-Z0-9._-]{8,64}$/.test(incomingId) ? incomingId : crypto.randomUUID();

  if (request.nextUrl.pathname.startsWith("/api/v1/auth/")) {
    const burst = checkCoarseEdgeBurst(extractEdgeIp(request), Date.now());
    if (!burst.allowed) {
      return NextResponse.json(
        {
          error: {
            code: "EDGE_RATE_LIMIT_EXCEEDED",
            message: "Too many authentication requests from this network; please wait",
            requestId,
          },
        },
        {
          status: 429,
          headers: {
            "x-request-id": requestId,
            "retry-after": String(burst.retryAfterSeconds),
            "cache-control": "no-store",
          },
        },
      );
    }
  }

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-request-id", requestId);

  const response = NextResponse.next({
    request: { headers: requestHeaders },
  });
  response.headers.set("x-request-id", requestId);
  return response;
}

export const config = {
  matcher: ["/api/v1/:path*"],
};
