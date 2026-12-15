import "server-only";

import { cookies } from "next/headers";
import type { UserRole } from "@/generated/prisma";
import { getPrismaClient } from "@/lib/db/prisma";
import { parseAuthSecurityEnv } from "@/lib/env/server";
import { resolveCookieSecurityConfig } from "@/lib/security/cookies";
import { hashSessionToken } from "@/lib/security/crypto";
import { resolveServerPageCsrfToken } from "@/lib/security/csrf";

export interface ServerPageSession {
  user: {
    id: string;
    fullName: string;
    role: UserRole;
  };
  session: {
    id: string;
    idleExpiresAt: Date;
    absoluteExpiresAt: Date;
  };
  csrfToken: string;
}

/**
 * Non-mutating server-side session lookup for Next.js App Router layouts and Server Components.
 * Verifies the opaque SHA-256 session cookie hash, active user status, and idle/absolute expiry.
 */
export async function getServerPageSession(): Promise<ServerPageSession | null> {
  const env = parseAuthSecurityEnv();
  const cookieConfig = resolveCookieSecurityConfig(env);
  const cookieStore = await cookies();
  const rawToken = cookieStore.get(cookieConfig.sessionCookieName)?.value?.trim();

  if (!rawToken) {
    return null;
  }

  const prisma = getPrismaClient();
  const tokenHash = hashSessionToken(rawToken);
  const now = new Date();

  const existing = await prisma.authSession.findUnique({
    where: { tokenHash },
    include: {
      user: {
        select: {
          id: true,
          fullName: true,
          role: true,
          status: true,
        },
      },
    },
  });

  if (
    !existing ||
    existing.status !== "ACTIVE" ||
    existing.user.status !== "ACTIVE" ||
    existing.absoluteExpiresAt <= now ||
    existing.idleExpiresAt <= now
  ) {
    return null;
  }

  return {
    user: {
      id: existing.user.id,
      fullName: existing.user.fullName,
      role: existing.user.role,
    },
    session: {
      id: existing.id,
      idleExpiresAt: existing.idleExpiresAt,
      absoluteExpiresAt: existing.absoluteExpiresAt,
    },
    csrfToken: resolveServerPageCsrfToken(
      cookieStore.get(cookieConfig.csrfCookieName)?.value,
      existing.id,
      env.csrfSigningSecret,
    ),
  };
}
