import "server-only";

import type { PrismaClient } from "@/generated/prisma";
import { AppHttpError } from "@/lib/http/responses";
import { recordAuditEvent } from "@/modules/audit/audit-service";
import { consumeActionBoundFreshOtp } from "@/modules/auth/fresh-otp-guard";
import { FRESH_OTP_POLICY } from "@/modules/auth/policies";
import type { AuthenticatedContext } from "@/modules/auth/session-service";

export interface InitiateStandardHandoverInput {
  toAdminUserId: string;
  outgoingChallengeId: string;
  reason: string;
  evidenceFileId?: string | null;
  requestId: string;
}

export interface CompleteStandardHandoverInput {
  handoverId: string;
  outgoingChallengeId: string;
  requestId: string;
}

/**
 * Phase 2 of the C-15 secure standard handover lifecycle:
 * Active administrator verifies a fresh `ADMIN_STANDARD_HANDOVER` OTP, validates that the
 * incoming nominee is an existing `ACTIVE` `MEMBER` user, supersedes any prior `PENDING`
 * handover from this admin, and records a `PENDING` `AdminHandoverRecord`.
 */
export async function initiateStandardAdminHandover(
  prisma: PrismaClient,
  auth: AuthenticatedContext,
  input: InitiateStandardHandoverInput,
) {
  if (auth.user.role !== "ADMIN" || auth.user.status !== "ACTIVE") {
    throw new AppHttpError(403, "FORBIDDEN", "Only the active administrator can initiate handover");
  }

  const trimmedReason = input.reason.trim();
  if (!trimmedReason) {
    throw new AppHttpError(400, "VALIDATION_ERROR", "Handover reason is required");
  }

  if (input.toAdminUserId === auth.user.id) {
    throw new AppHttpError(
      400,
      "INVALID_HANDOVER_TARGET",
      "Outgoing and incoming administrators must be distinct users",
    );
  }

  const now = new Date();

  return prisma.$transaction(async (tx) => {
    await consumeActionBoundFreshOtp(tx, {
      userId: auth.user.id,
      sessionId: auth.session.id,
      challengeId: input.outgoingChallengeId,
      sensitiveAction: "ADMIN_STANDARD_HANDOVER",
      now,
    });

    const targetUser = await tx.user.findUnique({
      where: { id: input.toAdminUserId },
      select: { id: true, fullName: true, role: true, status: true },
    });

    if (!targetUser) {
      throw new AppHttpError(404, "USER_NOT_FOUND", "Incoming administrator nominee not found");
    }

    if (targetUser.role !== "MEMBER" || targetUser.status !== "ACTIVE") {
      throw new AppHttpError(
        400,
        "INVALID_HANDOVER_NOMINEE",
        "Incoming administrator nominee must be an existing ACTIVE MEMBER account (C-15)",
      );
    }

    await tx.adminHandoverRecord.updateMany({
      where: {
        fromAdminUserId: auth.user.id,
        handoverType: "STANDARD_HANDOVER",
        status: "PENDING",
      },
      data: { status: "CANCELLED" },
    });

    const handover = await tx.adminHandoverRecord.create({
      data: {
        handoverType: "STANDARD_HANDOVER",
        fromAdminUserId: auth.user.id,
        toAdminUserId: targetUser.id,
        initiatedByUserId: auth.user.id,
        status: "PENDING",
        reason: trimmedReason,
        evidenceFileId: input.evidenceFileId ?? null,
      },
    });

    await recordAuditEvent(tx, {
      actorUserId: auth.user.id,
      actorRoleSnapshot: "ADMIN",
      action: "ADMIN_HANDOVER_INITIATED",
      entityType: "AdminHandoverRecord",
      entityId: handover.id,
      requestId: input.requestId,
      metadata: {
        handoverType: "STANDARD_HANDOVER",
        fromAdminUserId: auth.user.id,
        toAdminUserId: targetUser.id,
      },
    });

    return {
      handoverId: handover.id,
      status: handover.status,
      fromAdminUserId: auth.user.id,
      toAdminUserId: targetUser.id,
      toAdminFullName: targetUser.fullName,
      createdAt: handover.createdAt,
    };
  });
}

/**
 * Lists pending standard handovers visible to the authenticated user:
 * - Active `ADMIN` sees pending handovers they initiated.
 * - Active `MEMBER` nominee sees pending handovers addressed to `toAdminUserId === auth.user.id`.
 */
export async function listPendingStandardHandovers(
  prisma: PrismaClient,
  auth: AuthenticatedContext,
) {
  const cutoff = new Date(Date.now() - FRESH_OTP_POLICY.validityMs);

  const records = await prisma.adminHandoverRecord.findMany({
    where: {
      handoverType: "STANDARD_HANDOVER",
      status: "PENDING",
      ...(auth.user.role === "ADMIN"
        ? { fromAdminUserId: auth.user.id }
        : { toAdminUserId: auth.user.id }),
    },
    orderBy: { createdAt: "desc" },
    include: {
      fromAdminUser: { select: { id: true, fullName: true } },
      toAdminUser: { select: { id: true, fullName: true } },
    },
  });

  const items = await Promise.all(
    records.map(async (record) => {
      const nomineeOtp = await prisma.otpChallenge.findFirst({
        where: {
          userId: record.toAdminUserId,
          purpose: "ADMIN_HANDOVER",
          sensitiveAction: "ADMIN_STANDARD_HANDOVER",
          actionResourceId: record.id,
          status: "VERIFIED",
          consumedAt: null,
          verifiedAt: { gte: cutoff },
          sessionId: { not: null },
        },
        orderBy: { verifiedAt: "desc" },
        select: { id: true, sessionId: true, verifiedAt: true },
      });

      const nomineeAccepted =
        Boolean(nomineeOtp) &&
        (auth.user.role !== "ADMIN" || nomineeOtp?.sessionId !== auth.session.id);

      return {
        handoverId: record.id,
        status: record.status,
        reason: record.reason,
        fromAdminUser: record.fromAdminUser,
        toAdminUser: record.toAdminUser,
        createdAt: record.createdAt,
        nomineeAccepted,
        nomineeAcceptedAt: nomineeAccepted ? (nomineeOtp?.verifiedAt ?? null) : null,
      };
    }),
  );

  return { items };
}

/**
 * Phase 4 of the C-15 secure standard handover lifecycle (POL-11 Option B1, FR-17-06, BR-57):
 * 1. Consumes outgoing admin's single-use fresh OTP bound to `ADMIN_STANDARD_HANDOVER` & outgoing session.
 * 2. Atomically consumes incoming nominee's single-use `ADMIN_HANDOVER` OTP verified within 10m inside
 *    the nominee's own independent authenticated session (`session_id <> auth.session.id`) and bound
 *    to `action_resource_id = handoverId`.
 * 3. Deactivates outgoing admin (`INACTIVE`) and revokes all outgoing active sessions.
 * 4. Activates incoming nominee (`role = ADMIN`, `status = ACTIVE`).
 * 5. Updates `AdminHandoverRecord` (`COMPLETED`) and appends `AuditLog` preserving historical attribution.
 */
export async function completeStandardAdminHandover(
  prisma: PrismaClient,
  auth: AuthenticatedContext,
  input: CompleteStandardHandoverInput,
) {
  if (auth.user.role !== "ADMIN" || auth.user.status !== "ACTIVE") {
    throw new AppHttpError(403, "FORBIDDEN", "Only the active administrator can perform handover");
  }

  const now = new Date();
  const cutoff = new Date(now.getTime() - FRESH_OTP_POLICY.validityMs);

  return prisma.$transaction(async (tx) => {
    const handover = await tx.adminHandoverRecord.findUnique({
      where: { id: input.handoverId },
    });

    if (
      !handover ||
      handover.handoverType !== "STANDARD_HANDOVER" ||
      handover.status !== "PENDING" ||
      handover.fromAdminUserId !== auth.user.id
    ) {
      throw new AppHttpError(
        404,
        "HANDOVER_NOT_FOUND",
        "Pending standard handover record for active administrator not found",
      );
    }

    if (handover.toAdminUserId === auth.user.id) {
      throw new AppHttpError(
        400,
        "INVALID_HANDOVER_TARGET",
        "Outgoing and incoming administrators must be distinct users",
      );
    }

    const targetUser = await tx.user.findUnique({
      where: { id: handover.toAdminUserId },
      select: { id: true, fullName: true, role: true, status: true },
    });

    if (!targetUser || targetUser.role !== "MEMBER" || targetUser.status !== "ACTIVE") {
      throw new AppHttpError(
        400,
        "INVALID_HANDOVER_NOMINEE",
        "Incoming administrator nominee must remain an ACTIVE MEMBER user",
      );
    }

    // 1. Outgoing admin single-use fresh OTP bound to ADMIN_STANDARD_HANDOVER & outgoing session
    await consumeActionBoundFreshOtp(tx, {
      userId: auth.user.id,
      sessionId: auth.session.id,
      challengeId: input.outgoingChallengeId,
      sensitiveAction: "ADMIN_STANDARD_HANDOVER",
      actionResourceId: handover.id,
      now,
    });

    // 2. Incoming nominee single-use OTP verified in nominee's own independent session (C-15)
    const incomingConsumed = await tx.$queryRaw<Array<{ id: string }>>`
      UPDATE "otp_challenges"
      SET "status" = 'CONSUMED'::"OtpChallengeStatus",
          "consumed_at" = ${now}
      WHERE "id" = (
        SELECT "id"
        FROM "otp_challenges"
        WHERE "user_id" = ${targetUser.id}::uuid
          AND "session_id" IS NOT NULL
          AND "session_id" <> ${auth.session.id}::uuid
          AND "purpose" = 'ADMIN_HANDOVER'::"OtpPurpose"
          AND "sensitive_action" = 'ADMIN_STANDARD_HANDOVER'::"SensitiveActionKey"
          AND "action_resource_id" = ${handover.id}
          AND "status" = 'VERIFIED'::"OtpChallengeStatus"
          AND "consumed_at" IS NULL
          AND "verified_at" IS NOT NULL
          AND "verified_at" >= ${cutoff}
        ORDER BY "verified_at" DESC
        LIMIT 1
        FOR UPDATE
      )
      RETURNING "id"::text AS id
    `;

    if (incomingConsumed.length !== 1) {
      throw new AppHttpError(
        403,
        "INCOMING_ADMIN_OTP_REQUIRED",
        "Incoming nominee must verify a fresh handover OTP in their own session within the last 10 minutes",
      );
    }

    // 3. Deactivate outgoing admin first so uq_single_active_admin stays satisfied
    await tx.user.update({
      where: { id: auth.user.id },
      data: { status: "INACTIVE" },
    });

    await tx.authSession.updateMany({
      where: {
        userId: auth.user.id,
        status: "ACTIVE",
      },
      data: {
        status: "REVOKED",
        revokedAt: now,
        revocationReason: "ADMIN_HANDOVER",
      },
    });

    // 4. Activate incoming admin
    await tx.user.update({
      where: { id: targetUser.id },
      data: {
        role: "ADMIN",
        status: "ACTIVE",
      },
    });

    // 5. Complete handover & record immutable audit entry
    await tx.adminHandoverRecord.update({
      where: { id: handover.id },
      data: {
        status: "COMPLETED",
        completedAt: now,
      },
    });

    await recordAuditEvent(tx, {
      actorUserId: auth.user.id,
      actorRoleSnapshot: "ADMIN",
      action: "ADMIN_HANDOVER_COMPLETED",
      entityType: "AdminHandoverRecord",
      entityId: handover.id,
      requestId: input.requestId,
      metadata: {
        handoverType: "STANDARD_HANDOVER",
        fromAdminUserId: auth.user.id,
        toAdminUserId: targetUser.id,
      },
    });

    return {
      handoverId: handover.id,
      fromAdminUserId: auth.user.id,
      toAdminUserId: targetUser.id,
      completedAt: now,
    };
  });
}

/**
 * Emergency administrator recovery remains explicitly gated until two independent emergency
 * recovery custodian identities and confirmations are recorded under POL-11 (2026-12-07).
 */
export async function executeEmergencyAdminRecovery(): Promise<never> {
  throw new AppHttpError(
    403,
    "EMERGENCY_RECOVERY_GATED",
    "Emergency recovery is disabled until two independent emergency recovery custodian identities and confirmations are recorded under POL-11",
  );
}
