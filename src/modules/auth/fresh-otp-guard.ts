import "server-only";

import type { Prisma, SensitiveActionKey } from "@/generated/prisma";
import { AppHttpError } from "@/lib/http/responses";
import { FRESH_OTP_POLICY } from "@/modules/auth/policies";

export interface ConsumeActionBoundFreshOtpInput {
  userId: string;
  sessionId: string;
  challengeId: string;
  sensitiveAction: SensitiveActionKey;
  actionResourceId?: string | null;
  now?: Date;
}

/**
 * Atomically verifies and consumes a single-use, action-bound fresh OTP authorization (POL-10).
 * Enforces:
 * - Same authenticated user & session
 * - Exact matching `SensitiveActionKey`
 * - Verified within the preceding 10 minutes
 * - Optional target resource match if bound
 * - Atomic transition `VERIFIED -> CONSUMED` so concurrent requests cannot reuse the same OTP
 */
export async function consumeActionBoundFreshOtp(
  tx: Prisma.TransactionClient,
  input: ConsumeActionBoundFreshOtpInput,
): Promise<{ challengeId: string; consumedAt: Date }> {
  if (input.sensitiveAction === "ADMIN_EMERGENCY_RECOVERY") {
    throw new AppHttpError(
      403,
      "EMERGENCY_RECOVERY_GATED",
      "Emergency recovery is disabled until two independent emergency recovery custodians are confirmed under POL-11",
    );
  }

  const now = input.now ?? new Date();
  const cutoff = new Date(now.getTime() - FRESH_OTP_POLICY.validityMs);
  const resourceFilter = input.actionResourceId ?? null;

  const updatedRows = await tx.$queryRaw<Array<{ id: string }>>`
    UPDATE "otp_challenges"
    SET "status" = 'CONSUMED'::"OtpChallengeStatus",
        "consumed_at" = ${now}
    WHERE "id" = ${input.challengeId}::uuid
      AND "user_id" = ${input.userId}::uuid
      AND "session_id" = ${input.sessionId}::uuid
      AND "purpose" IN ('SENSITIVE_ACTION'::"OtpPurpose", 'ADMIN_HANDOVER'::"OtpPurpose")
      AND "sensitive_action" = ${input.sensitiveAction}::"SensitiveActionKey"
      AND "status" = 'VERIFIED'::"OtpChallengeStatus"
      AND "consumed_at" IS NULL
      AND "verified_at" IS NOT NULL
      AND "verified_at" >= ${cutoff}
      AND (
        "action_resource_id" IS NULL
        OR (${resourceFilter}::text IS NOT NULL AND "action_resource_id" = ${resourceFilter}::text)
      )
    RETURNING "id"::text AS id
  `;

  if (updatedRows.length !== 1) {
    throw new AppHttpError(
      403,
      "FRESH_OTP_REQUIRED",
      `A valid, unconsumed fresh OTP authorization within ${FRESH_OTP_POLICY.validityMinutes} minutes is required for ${input.sensitiveAction}`,
    );
  }

  return {
    challengeId: updatedRows[0]!.id,
    consumedAt: now,
  };
}
