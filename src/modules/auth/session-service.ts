import "server-only";

import type { NextRequest } from "next/server";
import type { Prisma, PrismaClient, UserRole } from "@/generated/prisma";
import type { AuthSecurityEnv } from "@/lib/env/server";
import { AppHttpError } from "@/lib/http/responses";
import { resolveCookieSecurityConfig } from "@/lib/security/cookies";
import { generateSessionToken, hashSessionToken } from "@/lib/security/crypto";
import { createSignedCsrfToken, validateCsrfAndOrigin } from "@/lib/security/csrf";
import { recordAuditEvent } from "@/modules/audit/audit-service";
import { SESSION_POLICY } from "@/modules/auth/policies";

export interface AuthenticatedContext {
  user: {
    id: string;
    phone: string;
    fullName: string;
    role: UserRole;
    status: string;
  };
  session: {
    id: string;
    idleExpiresAt: Date;
    absoluteExpiresAt: Date;
    freshOtpVerifiedAt: Date | null;
  };
  signedCsrfToken: string;
}

/**
 * Creates a new opaque SHA-256-hashed session under POL-09 role-tiered limits.
 * - ADMIN: max 1 active session (revokes any prior active admin sessions)
 * - MEMBER: max 3 concurrent sessions (revokes oldest active sessions beyond cap)
 */
export async function issueSessionForUser(
  tx: Prisma.TransactionClient,
  params: {
    userId: string;
    role: UserRole;
    userAgent?: string | null;
    env: AuthSecurityEnv;
    now?: Date;
  },
) {
  const now = params.now ?? new Date();
  const policy = SESSION_POLICY[params.role];

  const existingActive = await tx.authSession.findMany({
    where: {
      userId: params.userId,
      status: "ACTIVE",
    },
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });

  if (params.role === "ADMIN") {
    if (existingActive.length > 0) {
      await tx.authSession.updateMany({
        where: {
          userId: params.userId,
          status: "ACTIVE",
        },
        data: {
          status: "REVOKED",
          revokedAt: now,
          revocationReason: "NEW_ADMIN_LOGIN",
        },
      });
    }
  } else {
    const excessCount = existingActive.length - (policy.maxConcurrentSessions - 1);
    if (excessCount > 0) {
      const idsToRevoke = existingActive.slice(0, excessCount).map((s) => s.id);
      await tx.authSession.updateMany({
        where: { id: { in: idsToRevoke } },
        data: {
          status: "REVOKED",
          revokedAt: now,
          revocationReason: "CONCURRENT_SESSION_LIMIT",
        },
      });
    }
  }

  const rawToken = generateSessionToken();
  const tokenHash = hashSessionToken(rawToken);
  const idleExpiresAt = new Date(now.getTime() + policy.idleTimeoutMs);
  const absoluteExpiresAt = new Date(now.getTime() + policy.absoluteLifetimeMs);

  const session = await tx.authSession.create({
    data: {
      userId: params.userId,
      tokenHash,
      status: "ACTIVE",
      lastActivityAt: now,
      idleExpiresAt,
      absoluteExpiresAt,
      userAgent: params.userAgent?.slice(0, 256) ?? null,
    },
  });

  const signedCsrfToken = createSignedCsrfToken(session.id, params.env.csrfSigningSecret);

  return {
    session,
    rawToken,
    signedCsrfToken,
  };
}

/**
 * Authenticates the current request using the host-only HttpOnly session cookie, enforces idle and
 * immutable absolute expiry, optionally enforces Origin + signed CSRF validation, and refreshes
 * idle expiry on qualifying activity without extending `absolute_expires_at` (POL-09, TECH-03).
 */
export async function requireAuthenticatedSession(
  prisma: PrismaClient,
  request: NextRequest,
  env: AuthSecurityEnv,
  options: {
    requireCsrf?: boolean;
    requiredRole?: UserRole;
    qualifyingActivity?: boolean;
  } = {},
): Promise<AuthenticatedContext> {
  const cookieConfig = resolveCookieSecurityConfig(env);
  const rawToken = request.cookies.get(cookieConfig.sessionCookieName)?.value?.trim();

  if (!rawToken) {
    throw new AppHttpError(401, "UNAUTHORIZED", "Authentication required");
  }

  const tokenHash = hashSessionToken(rawToken);
  const now = new Date();

  const existing = await prisma.authSession.findUnique({
    where: { tokenHash },
    include: {
      user: {
        select: {
          id: true,
          phone: true,
          fullName: true,
          role: true,
          status: true,
        },
      },
    },
  });

  if (!existing || existing.status !== "ACTIVE" || existing.user.status !== "ACTIVE") {
    throw new AppHttpError(401, "UNAUTHORIZED", "Invalid or inactive session");
  }

  if (existing.absoluteExpiresAt <= now || existing.idleExpiresAt <= now) {
    await prisma.authSession.update({
      where: { id: existing.id },
      data: { status: "EXPIRED" },
    });
    throw new AppHttpError(401, "SESSION_EXPIRED", "Session has expired");
  }

  if (options.requireCsrf) {
    const csrfCheck = validateCsrfAndOrigin(request, existing.id, env, cookieConfig);
    if (!csrfCheck.valid) {
      throw new AppHttpError(403, "CSRF_VALIDATION_FAILED", csrfCheck.reason);
    }
  }

  if (options.requiredRole && existing.user.role !== options.requiredRole) {
    throw new AppHttpError(403, "FORBIDDEN", "Insufficient role privileges");
  }

  let effectiveIdleExpiresAt = existing.idleExpiresAt;
  if (options.qualifyingActivity !== false) {
    const policy = SESSION_POLICY[existing.user.role];
    const candidateIdle = new Date(now.getTime() + policy.idleTimeoutMs);
    effectiveIdleExpiresAt =
      candidateIdle > existing.absoluteExpiresAt ? existing.absoluteExpiresAt : candidateIdle;

    await prisma.authSession.update({
      where: { id: existing.id },
      data: {
        lastActivityAt: now,
        idleExpiresAt: effectiveIdleExpiresAt,
      },
    });
  }

  const signedCsrfToken = createSignedCsrfToken(existing.id, env.csrfSigningSecret);

  return {
    user: existing.user,
    session: {
      id: existing.id,
      idleExpiresAt: effectiveIdleExpiresAt,
      absoluteExpiresAt: existing.absoluteExpiresAt,
      freshOtpVerifiedAt: existing.freshOtpVerifiedAt,
    },
    signedCsrfToken,
  };
}

/**
 * Revokes an active session on explicit logout and logs the security event (FR-02-06).
 */
export async function revokeSessionOnLogout(
  prisma: PrismaClient,
  auth: AuthenticatedContext,
  requestId: string,
): Promise<void> {
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await tx.authSession.updateMany({
      where: {
        id: auth.session.id,
        userId: auth.user.id,
        status: "ACTIVE",
      },
      data: {
        status: "REVOKED",
        revokedAt: now,
        revocationReason: "USER_LOGOUT",
      },
    });

    await recordAuditEvent(tx, {
      actorUserId: auth.user.id,
      actorRoleSnapshot: auth.user.role,
      action: "USER_LOGOUT",
      entityType: "AuthSession",
      entityId: auth.session.id,
      requestId,
    });
  });
}
