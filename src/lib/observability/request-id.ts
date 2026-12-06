import "server-only";

import { randomUUID } from "node:crypto";

export const REQUEST_ID_HEADER = "x-request-id";

/**
 * Resolves an incoming request ID when safe/valid, or generates a fresh UUID.
 * Supports error correlation across Route Handlers and logs (SRS NFR-6-02).
 */
export function resolveRequestId(incomingHeader?: string | null): string {
  const candidate = incomingHeader?.trim();
  if (candidate && /^[a-zA-Z0-9._-]{8,64}$/.test(candidate)) {
    return candidate;
  }
  return randomUUID();
}
