import "server-only";

import { randomUUID } from "node:crypto";
import type { OtpPurpose, PrismaClient, SensitiveActionKey } from "@/generated/prisma";
import type { AuthSecurityEnv } from "@/lib/env/server";
import { AppHttpError } from "@/lib/http/responses";
import {
  generateNumericOtp,
  hashOtpCode,
  hashRateLimitIdentifier,
  normalizePhoneNumber,
  verifyOtpCodeHash,
} from "@/lib/security/crypto";
import { consumeNeonRateLimit } from "@/lib/security/rate-limit";
import { recordAuditEvent } from "@/modules/audit/audit-service";
import { OTP_POLICY, SENSITIVE_ACTION_LABELS } from "@/modules/auth/policies";
import { type AuthenticatedContext, issueSessionForUser } from "@/modules/auth/session-service";
import type { SmsProvider } from "@/modules/notifications/sms-provider";

export interface RequestOtpInput {
  purpose: OtpPurpose;
  phone?: string;
  sensitiveAction?: SensitiveActionKey;
  actionResourceId?: string;
  clientIp: string;
  requestId: string;
  auth?: AuthenticatedContext;
}

export interface RequestOtpOutput {
  accepted: boolean;
  challengeId?: string;
  purpose: OtpPurpose;
  cooldownSeconds: number;
  expiresInMinutes: number;
}

/**
 * Issues a 6-digit numeric OTP challenge stored strictly as a keyed HMAC-SHA256 hash (POL-08, POL-10, POL-12, TECH-09).
 */
export async function requestOtpChallenge(
  prisma: PrismaClient,
  env: AuthSecurityEnv,
  smsProvider: SmsProvider,
  input: RequestOtpInput,
): Promise<RequestOtpOutput> {
  if (input.purpose === "ADMIN_RECOVERY" || input.sensitiveAction === "ADMIN_EMERGENCY_RECOVERY") {
    throw new AppHttpError(
      403,
      "EMERGENCY_RECOVERY_GATED",
      "Emergency recovery is disabled until two independent emergency recovery custodians are confirmed under POL-11",
    );
  }

  const now = new Date();
  const ipLimit = await consumeNeonRateLimit(prisma, {
    scope: "otp_request_ip",
    identifier: input.clientIp,
    hmacSecret: env.otpHmacSecret,
    maxHits: OTP_POLICY.maxSendsPerIpWindow,
    windowMs: OTP_POLICY.ipRateLimitWindowMs,
    now,
  });

  if (!ipLimit.allowed) {
    throw new AppHttpError(
      429,
      "RATE_LIMIT_EXCEEDED",
      "Too many OTP requests from this network; please wait before retrying",
      ipLimit.retryAfterSeconds,
    );
  }

  let targetPhoneRaw: string;
  let targetUserId: string | null = null;
  let sessionId: string | null = null;
  let sensitiveAction: SensitiveActionKey | null = null;
  let actionResourceId: string | null = null;
  let userExistsAndActive = true;

  if (input.purpose === "LOGIN") {
    if (!input.phone) {
      throw new AppHttpError(400, "VALIDATION_ERROR", "Phone number is required for login OTP");
    }
    try {
      targetPhoneRaw = normalizePhoneNumber(input.phone);
    } catch {
      throw new AppHttpError(400, "VALIDATION_ERROR", "Invalid phone number format");
    }

    const user = await prisma.user.findUnique({
      where: { phone: targetPhoneRaw },
      select: { id: true, status: true },
    });
    if (!user || user.status !== "ACTIVE") {
      userExistsAndActive = false;
    } else {
      targetUserId = user.id;
    }
  } else if (input.purpose === "SENSITIVE_ACTION") {
    if (!input.auth) {
      throw new AppHttpError(401, "UNAUTHORIZED", "Authentication required");
    }
    if (input.auth.user.role !== "ADMIN" || input.auth.user.status !== "ACTIVE") {
      throw new AppHttpError(403, "FORBIDDEN", "Active administrator session is required");
    }
    if (!input.sensitiveAction) {
      throw new AppHttpError(
        400,
        "VALIDATION_ERROR",
        "sensitiveAction is required for SENSITIVE_ACTION OTP",
      );
    }

    targetPhoneRaw = input.auth.user.phone;
    targetUserId = input.auth.user.id;
    sessionId = input.auth.session.id;
    sensitiveAction = input.sensitiveAction;
    actionResourceId = input.actionResourceId ?? null;
  } else {
    // ADMIN_HANDOVER (C-15: strictly bound to the requesting user's own session & phone — never relayed)
    if (!input.auth) {
      throw new AppHttpError(401, "UNAUTHORIZED", "Authentication required");
    }
    if (input.auth.user.status !== "ACTIVE") {
      throw new AppHttpError(403, "FORBIDDEN", "Active user session is required");
    }

    if (!input.actionResourceId) {
      throw new AppHttpError(
        400,
        "VALIDATION_ERROR",
        "actionResourceId (handoverId) is required for ADMIN_HANDOVER OTP",
      );
    }

    const handover = await prisma.adminHandoverRecord.findUnique({
      where: { id: input.actionResourceId },
      select: {
        id: true,
        handoverType: true,
        status: true,
        fromAdminUserId: true,
        toAdminUserId: true,
      },
    });

    if (
      !handover ||
      handover.handoverType !== "STANDARD_HANDOVER" ||
      handover.status !== "PENDING"
    ) {
      throw new AppHttpError(
        404,
        "HANDOVER_NOT_FOUND",
        "Pending standard handover record not found",
      );
    }

    if (input.auth.user.role === "ADMIN") {
      if (handover.fromAdminUserId !== input.auth.user.id) {
        throw new AppHttpError(
          403,
          "FORBIDDEN",
          "Handover record belongs to another administrator",
        );
      }
    } else if (handover.toAdminUserId !== input.auth.user.id) {
      throw new AppHttpError(
        403,
        "FORBIDDEN",
        "Only the designated incoming nominee may verify handover acceptance",
      );
    }

    sessionId = input.auth.session.id;
    sensitiveAction = "ADMIN_STANDARD_HANDOVER";
    actionResourceId = handover.id;
    targetPhoneRaw = input.auth.user.phone;
    targetUserId = input.auth.user.id;
  }

  const phoneLimit = await consumeNeonRateLimit(prisma, {
    scope: "otp_request_phone",
    identifier: targetPhoneRaw,
    hmacSecret: env.otpHmacSecret,
    maxHits: OTP_POLICY.maxSendsPerPhoneWindow,
    windowMs: OTP_POLICY.phoneRateLimitWindowMs,
    now,
  });

  if (!phoneLimit.allowed) {
    throw new AppHttpError(
      429,
      "RATE_LIMIT_EXCEEDED",
      "Maximum OTP sends per 15 minutes reached for this phone number",
      phoneLimit.retryAfterSeconds,
    );
  }

  // Non-enumerating response for unknown/inactive login phones
  if (!userExistsAndActive) {
    return {
      accepted: true,
      purpose: input.purpose,
      cooldownSeconds: OTP_POLICY.resendCooldownSeconds,
      expiresInMinutes: OTP_POLICY.validityMinutes,
    };
  }

  const existingPending = await prisma.otpChallenge.findFirst({
    where: {
      phone: targetPhoneRaw,
      purpose: input.purpose,
      status: "PENDING",
      expiresAt: { gt: now },
    },
    orderBy: { createdAt: "desc" },
    select: { id: true, resendAvailableAt: true },
  });

  if (existingPending && existingPending.resendAvailableAt > now) {
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((existingPending.resendAvailableAt.getTime() - now.getTime()) / 1000),
    );
    throw new AppHttpError(
      429,
      "OTP_RESEND_COOLDOWN",
      "Please wait before requesting another OTP",
      retryAfterSeconds,
    );
  }

  const challengeId = randomUUID();
  const code = generateNumericOtp();
  const codeHash = hashOtpCode(challengeId, code, env.otpHmacSecret);
  const expiresAt = new Date(now.getTime() + OTP_POLICY.validityMs);
  const resendAvailableAt = new Date(now.getTime() + OTP_POLICY.resendCooldownMs);
  const requestIpHash = hashRateLimitIdentifier("otp_req_ip", input.clientIp, env.otpHmacSecret);

  await prisma.$transaction(async (tx) => {
    // Supersede any prior pending challenges for the same phone + purpose (POL-08)
    await tx.otpChallenge.updateMany({
      where: {
        phone: targetPhoneRaw,
        purpose: input.purpose,
        status: "PENDING",
      },
      data: { status: "EXPIRED" },
    });

    await tx.otpChallenge.create({
      data: {
        id: challengeId,
        userId: targetUserId,
        sessionId,
        phone: targetPhoneRaw,
        purpose: input.purpose,
        sensitiveAction,
        actionResourceId,
        codeHash,
        status: "PENDING",
        attemptCount: 0,
        maxAttempts: OTP_POLICY.maxAttempts,
        expiresAt,
        resendAvailableAt,
        requestIpHash,
      },
    });

    await recordAuditEvent(tx, {
      actorUserId: input.auth?.user.id ?? targetUserId,
      actorRoleSnapshot: input.auth?.user.role ?? null,
      action: "OTP_CHALLENGE_REQUESTED",
      entityType: "OtpChallenge",
      entityId: challengeId,
      requestId: input.requestId,
      metadata: {
        purpose: input.purpose,
        sensitiveAction,
      },
    });
  });

  await smsProvider.sendOtpSms({
    toPhone: targetPhoneRaw,
    purpose: input.purpose,
    code,
    expiresInMinutes: OTP_POLICY.validityMinutes,
    actionLabel: sensitiveAction ? SENSITIVE_ACTION_LABELS[sensitiveAction] : undefined,
  });

  return {
    accepted: true,
    ...(input.purpose !== "LOGIN" ? { challengeId } : {}),
    purpose: input.purpose,
    cooldownSeconds: OTP_POLICY.resendCooldownSeconds,
    expiresInMinutes: OTP_POLICY.validityMinutes,
  };
}

export interface VerifyOtpInput {
  purpose: OtpPurpose;
  code: string;
  phone?: string;
  challengeId?: string;
  sensitiveAction?: SensitiveActionKey;
  clientIp: string;
  userAgent?: string | null;
  requestId: string;
  auth?: AuthenticatedContext;
}

export type VerifyOtpOutput =
  | {
      kind: "LOGIN";
      user: { id: string; fullName: string; role: string };
      session: { id: string; idleExpiresAt: Date; absoluteExpiresAt: Date };
      rawSessionToken: string;
      signedCsrfToken: string;
    }
  | {
      kind: "ACTION_VERIFIED";
      challengeId: string;
      purpose: OtpPurpose;
      sensitiveAction: SensitiveActionKey;
      verifiedAt: Date;
      expiresAt: Date;
    };

/**
 * Verifies an OTP challenge under POL-08, POL-09, and POL-10.
 * Failed verification attempts are durably committed (never rolled back) so attempt counters and
 * LOCKED states cannot be bypassed.
 */
export async function verifyOtpChallenge(
  prisma: PrismaClient,
  env: AuthSecurityEnv,
  input: VerifyOtpInput,
): Promise<VerifyOtpOutput> {
  if (input.purpose === "ADMIN_RECOVERY" || input.sensitiveAction === "ADMIN_EMERGENCY_RECOVERY") {
    throw new AppHttpError(
      403,
      "EMERGENCY_RECOVERY_GATED",
      "Emergency recovery is disabled until two independent emergency recovery custodians are confirmed under POL-11",
    );
  }

  const now = new Date();
  const ipLimit = await consumeNeonRateLimit(prisma, {
    scope: "otp_verify_ip",
    identifier: input.clientIp,
    hmacSecret: env.otpHmacSecret,
    maxHits: OTP_POLICY.maxVerifyIpAttempts,
    windowMs: OTP_POLICY.verifyIpWindowMs,
    now,
  });

  if (!ipLimit.allowed) {
    throw new AppHttpError(
      429,
      "RATE_LIMIT_EXCEEDED",
      "Too many OTP verification attempts from this network",
      ipLimit.retryAfterSeconds,
    );
  }

  let lookupPhone: string;
  if (input.purpose === "LOGIN") {
    if (!input.phone) {
      throw new AppHttpError(400, "VALIDATION_ERROR", "Phone number is required");
    }
    try {
      lookupPhone = normalizePhoneNumber(input.phone);
    } catch {
      throw new AppHttpError(400, "VALIDATION_ERROR", "Invalid phone number format");
    }
  } else {
    if (!input.auth || input.auth.user.status !== "ACTIVE") {
      throw new AppHttpError(403, "FORBIDDEN", "Active authenticated session is required");
    }
    if (input.purpose === "SENSITIVE_ACTION") {
      if (input.auth.user.role !== "ADMIN") {
        throw new AppHttpError(403, "FORBIDDEN", "Active administrator session is required");
      }
      if (!input.sensitiveAction) {
        throw new AppHttpError(400, "VALIDATION_ERROR", "sensitiveAction is required");
      }
    }
    lookupPhone = input.auth.user.phone;
  }

  const txOutcome = await prisma.$transaction(
    async (
      tx,
    ): Promise<{ ok: true; data: VerifyOtpOutput } | { ok: false; error: AppHttpError }> => {
      type LockedChallengeRow = {
        id: string;
        user_id: string | null;
        session_id: string | null;
        purpose: OtpPurpose;
        sensitive_action: SensitiveActionKey | null;
        code_hash: string;
        status: string;
        attempt_count: number;
        max_attempts: number;
        expires_at: Date;
      };

      const rows = input.challengeId
        ? await tx.$queryRaw<LockedChallengeRow[]>`
            SELECT "id"::text, "user_id"::text, "session_id"::text, "purpose", "sensitive_action",
                   "code_hash", "status"::text, "attempt_count", "max_attempts", "expires_at"
            FROM "otp_challenges"
            WHERE "id" = ${input.challengeId}::uuid
              AND "phone" = ${lookupPhone}
              AND "purpose" = ${input.purpose}::"OtpPurpose"
            FOR UPDATE
          `
        : await tx.$queryRaw<LockedChallengeRow[]>`
            SELECT "id"::text, "user_id"::text, "session_id"::text, "purpose", "sensitive_action",
                   "code_hash", "status"::text, "attempt_count", "max_attempts", "expires_at"
            FROM "otp_challenges"
            WHERE "phone" = ${lookupPhone}
              AND "purpose" = ${input.purpose}::"OtpPurpose"
              AND "status" = 'PENDING'::"OtpChallengeStatus"
            ORDER BY "created_at" DESC
            LIMIT 1
            FOR UPDATE
          `;

      const challenge = rows[0];
      if (!challenge || challenge.status !== "PENDING") {
        return {
          ok: false,
          error: new AppHttpError(401, "OTP_INVALID_OR_EXPIRED", "Invalid or expired OTP"),
        };
      }

      if (input.auth) {
        if (challenge.user_id && challenge.user_id !== input.auth.user.id) {
          return {
            ok: false,
            error: new AppHttpError(403, "FORBIDDEN", "OTP challenge belongs to a different user"),
          };
        }
        if (challenge.session_id && challenge.session_id !== input.auth.session.id) {
          return {
            ok: false,
            error: new AppHttpError(
              403,
              "FORBIDDEN",
              "OTP challenge belongs to a different session",
            ),
          };
        }
        if (
          input.purpose === "SENSITIVE_ACTION" &&
          challenge.sensitive_action !== input.sensitiveAction
        ) {
          return {
            ok: false,
            error: new AppHttpError(
              403,
              "FORBIDDEN",
              "OTP challenge is bound to a different sensitive action",
            ),
          };
        }
      }

      if (challenge.expires_at <= now) {
        await tx.otpChallenge.update({
          where: { id: challenge.id },
          data: { status: "EXPIRED" },
        });
        return {
          ok: false,
          error: new AppHttpError(401, "OTP_INVALID_OR_EXPIRED", "OTP challenge has expired"),
        };
      }

      if (challenge.attempt_count >= challenge.max_attempts) {
        await tx.otpChallenge.update({
          where: { id: challenge.id },
          data: { status: "LOCKED" },
        });
        return {
          ok: false,
          error: new AppHttpError(
            429,
            "OTP_CHALLENGE_LOCKED",
            "OTP challenge locked after maximum attempts",
          ),
        };
      }

      const codeValid = verifyOtpCodeHash(
        challenge.id,
        input.code,
        challenge.code_hash,
        env.otpHmacSecret,
        env.otpHmacSecretPrevious,
      );

      if (!codeValid) {
        const nextAttempts = challenge.attempt_count + 1;
        const locked = nextAttempts >= challenge.max_attempts;
        await tx.otpChallenge.update({
          where: { id: challenge.id },
          data: {
            attemptCount: nextAttempts,
            status: locked ? "LOCKED" : "PENDING",
          },
        });

        await recordAuditEvent(tx, {
          actorUserId: input.auth?.user.id ?? challenge.user_id,
          actorRoleSnapshot: input.auth?.user.role ?? null,
          action: locked ? "OTP_CHALLENGE_LOCKED" : "OTP_VERIFY_FAILED",
          entityType: "OtpChallenge",
          entityId: challenge.id,
          requestId: input.requestId,
          metadata: {
            purpose: input.purpose,
            attemptCount: nextAttempts,
          },
        });

        return {
          ok: false,
          error: locked
            ? new AppHttpError(
                429,
                "OTP_CHALLENGE_LOCKED",
                "OTP challenge locked after maximum failed attempts",
              )
            : new AppHttpError(401, "OTP_INVALID_OR_EXPIRED", "Invalid OTP code"),
        };
      }

      if (input.purpose === "LOGIN") {
        if (!challenge.user_id) {
          return {
            ok: false,
            error: new AppHttpError(401, "OTP_INVALID_OR_EXPIRED", "Invalid OTP challenge"),
          };
        }

        const user = await tx.user.findUnique({
          where: { id: challenge.user_id },
          select: { id: true, fullName: true, role: true, status: true },
        });

        if (!user || user.status !== "ACTIVE") {
          return {
            ok: false,
            error: new AppHttpError(403, "ACCOUNT_INACTIVE", "User account is not active"),
          };
        }

        await tx.otpChallenge.update({
          where: { id: challenge.id },
          data: {
            status: "CONSUMED",
            verifiedAt: now,
            consumedAt: now,
          },
        });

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
          action: "USER_LOGIN_SUCCESS",
          entityType: "AuthSession",
          entityId: issued.session.id,
          requestId: input.requestId,
        });

        return {
          ok: true,
          data: {
            kind: "LOGIN",
            user: {
              id: user.id,
              fullName: user.fullName,
              role: user.role,
            },
            session: {
              id: issued.session.id,
              idleExpiresAt: issued.session.idleExpiresAt,
              absoluteExpiresAt: issued.session.absoluteExpiresAt,
            },
            rawSessionToken: issued.rawToken,
            signedCsrfToken: issued.signedCsrfToken,
          },
        };
      }

      // SENSITIVE_ACTION or ADMIN_HANDOVER: marks VERIFIED for single-use action-bound consumption
      if (!challenge.sensitive_action) {
        return {
          ok: false,
          error: new AppHttpError(
            400,
            "INVALID_CHALLENGE",
            "Challenge missing sensitiveAction binding",
          ),
        };
      }

      await tx.otpChallenge.update({
        where: { id: challenge.id },
        data: {
          status: "VERIFIED",
          verifiedAt: now,
        },
      });

      if (input.auth) {
        await tx.authSession.update({
          where: { id: input.auth.session.id },
          data: { freshOtpVerifiedAt: now },
        });
      }

      await recordAuditEvent(tx, {
        actorUserId: input.auth?.user.id ?? challenge.user_id,
        actorRoleSnapshot: input.auth?.user.role ?? null,
        action: "FRESH_OTP_VERIFIED",
        entityType: "OtpChallenge",
        entityId: challenge.id,
        requestId: input.requestId,
        metadata: {
          purpose: input.purpose,
          sensitiveAction: challenge.sensitive_action,
        },
      });

      return {
        ok: true,
        data: {
          kind: "ACTION_VERIFIED",
          challengeId: challenge.id,
          purpose: input.purpose,
          sensitiveAction: challenge.sensitive_action,
          verifiedAt: now,
          expiresAt: new Date(now.getTime() + 10 * 60 * 1000),
        },
      };
    },
  );

  if (!txOutcome.ok) {
    throw txOutcome.error;
  }

  return txOutcome.data;
}
