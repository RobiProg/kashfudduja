import "server-only";

import { randomUUID } from "node:crypto";
import type { OtpPurpose, PrismaClient, SensitiveActionKey } from "@/generated/prisma";
import type { AuthSecurityEnv } from "@/lib/env/server";
import { AppHttpError } from "@/lib/http/responses";
import { hashPassword, normalizeEmailAddress, verifyPasswordHash } from "@/lib/security/crypto";
import { consumeNeonRateLimit } from "@/lib/security/rate-limit";
import { recordAuditEvent } from "@/modules/audit/audit-service";
import { FRESH_OTP_POLICY } from "@/modules/auth/policies";
import { type AuthenticatedContext, issueSessionForUser } from "@/modules/auth/session-service";

// Precomputed dummy scrypt hash used for constant-time rejection when user/password is absent.
const DUMMY_PASSWORD_HASH = "scrypt$16384$8$1$000102030405060708090a0b0c0d0e0f$" + "00".repeat(64);

const PASSWORD_LOGIN_WINDOW_MS = 15 * 60 * 1000;

export async function loginWithEmailPassword(
  prisma: PrismaClient,
  env: AuthSecurityEnv,
  input: {
    email: string;
    password: string;
    clientIp: string;
    userAgent?: string | null;
    requestId: string;
  },
): Promise<{
  sessionResult: Awaited<ReturnType<typeof issueSessionForUser>>;
  user: {
    id: string;
    fullName: string;
    phone: string;
    email: string | null;
    role: "ADMIN" | "MEMBER";
    status: "ACTIVE" | "INACTIVE";
  };
}> {
  let normalizedEmail: string;
  try {
    normalizedEmail = normalizeEmailAddress(input.email);
  } catch {
    throw new AppHttpError(400, "VALIDATION_ERROR", "Invalid email address format");
  }

  const now = new Date();
  const [ipLimit, emailLimit] = await Promise.all([
    consumeNeonRateLimit(prisma, {
      scope: "login_password_ip",
      identifier: input.clientIp,
      hmacSecret: env.otpHmacSecret,
      maxHits: 15,
      windowMs: PASSWORD_LOGIN_WINDOW_MS,
      now,
    }),
    consumeNeonRateLimit(prisma, {
      scope: "login_password_email",
      identifier: normalizedEmail,
      hmacSecret: env.otpHmacSecret,
      maxHits: 8,
      windowMs: PASSWORD_LOGIN_WINDOW_MS,
      now,
    }),
  ]);

  if (!ipLimit.allowed || !emailLimit.allowed) {
    throw new AppHttpError(
      429,
      "RATE_LIMIT_EXCEEDED",
      "Too many sign-in attempts; please wait before retrying",
      Math.max(ipLimit.retryAfterSeconds, emailLimit.retryAfterSeconds),
    );
  }

  const user = await prisma.user.findFirst({
    where: { email: normalizedEmail },
    select: {
      id: true,
      fullName: true,
      phone: true,
      email: true,
      passwordHash: true,
      role: true,
      status: true,
    },
  });

  const candidateHash = user?.passwordHash ?? DUMMY_PASSWORD_HASH;
  const passwordMatches = await verifyPasswordHash(input.password, candidateHash);

  if (!user || user.status !== "ACTIVE" || !user.passwordHash || !passwordMatches) {
    await recordAuditEvent(prisma, {
      actorUserId: user?.id ?? null,
      actorRoleSnapshot: user?.role ?? null,
      action: "USER_LOGIN_PASSWORD_FAILED",
      entityType: "User",
      entityId: user?.id ?? null,
      requestId: input.requestId,
      metadata: {
        reason: "INVALID_CREDENTIALS",
      },
    });
    throw new AppHttpError(401, "INVALID_CREDENTIALS", "Invalid email or password");
  }

  const sessionResult = await prisma.$transaction(async (tx) => {
    const issued = await issueSessionForUser(tx, {
      userId: user.id,
      role: user.role,
      userAgent: input.userAgent,
      env,
      now,
    });

    await recordAuditEvent(tx, {
      actorUserId: user.id,
      actorRoleSnapshot: user.role,
      action: "USER_LOGIN_PASSWORD",
      entityType: "AuthSession",
      entityId: issued.session.id,
      requestId: input.requestId,
    });

    return issued;
  });

  return {
    sessionResult,
    user: {
      id: user.id,
      fullName: user.fullName,
      phone: user.phone,
      email: user.email,
      role: user.role,
      status: user.status,
    },
  };
}

/**
 * Re-authenticates an active user via current password for a single sensitive action (`POL-10`, `POL-20`)
 * and issues a single-use, session-bound verified `challengeId` consumable within 10 minutes.
 */
export async function verifyPasswordForSensitiveAction(
  prisma: PrismaClient,
  env: AuthSecurityEnv,
  auth: AuthenticatedContext,
  input: {
    password: string;
    sensitiveAction: SensitiveActionKey;
    actionResourceId?: string;
    clientIp: string;
    requestId: string;
  },
) {
  if (input.sensitiveAction === "ADMIN_EMERGENCY_RECOVERY") {
    throw new AppHttpError(
      403,
      "EMERGENCY_RECOVERY_GATED",
      "Emergency recovery is disabled until two independent emergency recovery custodians are confirmed under POL-11",
    );
  }

  const now = new Date();
  const limit = await consumeNeonRateLimit(prisma, {
    scope: "reauth_password_user",
    identifier: auth.user.id,
    hmacSecret: env.otpHmacSecret,
    maxHits: 6,
    windowMs: PASSWORD_LOGIN_WINDOW_MS,
    now,
  });
  if (!limit.allowed) {
    throw new AppHttpError(
      429,
      "RATE_LIMIT_EXCEEDED",
      "Too many verification attempts; please wait before retrying",
      limit.retryAfterSeconds,
    );
  }

  let purpose: OtpPurpose = "SENSITIVE_ACTION";
  if (input.sensitiveAction === "ADMIN_STANDARD_HANDOVER") {
    purpose = "ADMIN_HANDOVER";
    if (auth.user.role === "MEMBER") {
      if (!input.actionResourceId) {
        throw new AppHttpError(
          400,
          "VALIDATION_ERROR",
          "actionResourceId (handoverId) is required for nominee handover verification",
        );
      }
      const handover = await prisma.adminHandoverRecord.findUnique({
        where: { id: input.actionResourceId },
        select: { status: true, handoverType: true, toAdminUserId: true },
      });
      if (
        !handover ||
        handover.handoverType !== "STANDARD_HANDOVER" ||
        handover.status !== "PENDING" ||
        handover.toAdminUserId !== auth.user.id
      ) {
        throw new AppHttpError(
          403,
          "FORBIDDEN",
          "Only the designated active nominee may authorize this handover",
        );
      }
    } else if (auth.user.role !== "ADMIN") {
      throw new AppHttpError(403, "FORBIDDEN", "Administrator or nominee access required");
    }
  } else if (auth.user.role !== "ADMIN") {
    throw new AppHttpError(403, "FORBIDDEN", "Active administrator access is required");
  }

  const user = await prisma.user.findUnique({
    where: { id: auth.user.id },
    select: { id: true, phone: true, passwordHash: true, status: true },
  });
  if (!user || user.status !== "ACTIVE" || !user.passwordHash) {
    throw new AppHttpError(
      400,
      "PASSWORD_NOT_CONFIGURED",
      "Password authentication is not configured for this account; use SMS OTP instead",
    );
  }

  const matches = await verifyPasswordHash(input.password, user.passwordHash);
  if (!matches) {
    throw new AppHttpError(401, "INVALID_PASSWORD", "Current password is incorrect");
  }

  const challengeId = randomUUID();
  const expiresAt = new Date(now.getTime() + FRESH_OTP_POLICY.validityMs);

  await prisma.$transaction(async (tx) => {
    await tx.otpChallenge.create({
      data: {
        id: challengeId,
        userId: auth.user.id,
        sessionId: auth.session.id,
        phone: user.phone,
        purpose,
        sensitiveAction: input.sensitiveAction,
        actionResourceId: input.actionResourceId ?? null,
        codeHash: "PASSWORD_REAUTH_V1",
        status: "VERIFIED",
        attemptCount: 0,
        maxAttempts: 1,
        expiresAt,
        resendAvailableAt: now,
        verifiedAt: now,
      },
    });

    await tx.authSession.update({
      where: { id: auth.session.id },
      data: { freshOtpVerifiedAt: now },
    });

    await recordAuditEvent(tx, {
      actorUserId: auth.user.id,
      actorRoleSnapshot: auth.user.role,
      action: "FRESH_REAUTH_PASSWORD_VERIFIED",
      entityType: "OtpChallenge",
      entityId: challengeId,
      requestId: input.requestId,
      metadata: {
        sensitiveAction: input.sensitiveAction,
        actionResourceId: input.actionResourceId ?? null,
      },
    });
  });

  return {
    challengeId,
    sensitiveAction: input.sensitiveAction,
    expiresInMinutes: FRESH_OTP_POLICY.validityMinutes,
  };
}

/**
 * Sets or changes the authenticated user's email and password credential (`POL-20`).
 * Requires `currentPassword` whenever a password is already set on the account.
 */
export async function updatePasswordCredential(
  prisma: PrismaClient,
  auth: AuthenticatedContext,
  input: {
    currentPassword?: string;
    newPassword: string;
    email?: string;
    requestId: string;
  },
) {
  if (input.newPassword.length < 10 || input.newPassword.length > 128) {
    throw new AppHttpError(
      400,
      "VALIDATION_ERROR",
      "New password must be between 10 and 128 characters",
    );
  }

  let normalizedEmail: string | undefined;
  if (input.email !== undefined) {
    try {
      normalizedEmail = normalizeEmailAddress(input.email);
    } catch {
      throw new AppHttpError(400, "VALIDATION_ERROR", "Invalid email address format");
    }
  }

  const user = await prisma.user.findUnique({
    where: { id: auth.user.id },
    select: { id: true, email: true, passwordHash: true, status: true },
  });
  if (!user || user.status !== "ACTIVE") {
    throw new AppHttpError(403, "FORBIDDEN", "Active user account is required");
  }

  if (user.passwordHash) {
    if (!input.currentPassword) {
      throw new AppHttpError(
        400,
        "CURRENT_PASSWORD_REQUIRED",
        "Current password is required to change your password",
      );
    }
    const ok = await verifyPasswordHash(input.currentPassword, user.passwordHash);
    if (!ok) {
      throw new AppHttpError(401, "INVALID_PASSWORD", "Current password is incorrect");
    }
  }

  if (normalizedEmail && normalizedEmail !== user.email) {
    const emailOwner = await prisma.user.findFirst({
      where: { email: normalizedEmail, id: { not: user.id } },
      select: { id: true },
    });
    if (emailOwner) {
      throw new AppHttpError(
        409,
        "EMAIL_ALREADY_REGISTERED",
        "Email is already assigned to another user",
      );
    }
  }

  const newHash = await hashPassword(input.newPassword);
  const now = new Date();

  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: user.id },
      data: {
        ...(normalizedEmail !== undefined ? { email: normalizedEmail } : {}),
        passwordHash: newHash,
        passwordUpdatedAt: now,
      },
    });

    await recordAuditEvent(tx, {
      actorUserId: auth.user.id,
      actorRoleSnapshot: auth.user.role,
      action: "USER_PASSWORD_UPDATED",
      entityType: "User",
      entityId: user.id,
      requestId: input.requestId,
      metadata: {
        emailUpdated: normalizedEmail !== undefined,
      },
    });
  });

  return {
    updated: true,
    email: normalizedEmail ?? user.email,
    passwordUpdatedAt: now,
  };
}
