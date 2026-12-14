import "server-only";

import type { Prisma, PrismaClient } from "@/generated/prisma";
import type { AuthSecurityEnv } from "@/lib/env/server";
import { AppHttpError } from "@/lib/http/responses";
import { type ActiveAdminActor, recordAuditEvent } from "@/modules/audit/audit-service";
import { consumeActionBoundFreshOtp } from "@/modules/auth/fresh-otp-guard";

export interface SmsSettingPayload {
  providerMode: "sandbox" | "disabled";
  senderIdConfigured: boolean;
  notes?: string;
}

export interface UpdateSmsSettingInput {
  challengeId: string;
  providerMode: "sandbox" | "disabled";
  senderIdConfigured?: boolean;
  notes?: string;
  changeReason: string;
  requestId: string;
}

function assertActiveAdmin(actor: ActiveAdminActor): void {
  if (actor.role !== "ADMIN" || actor.status !== "ACTIVE") {
    throw new AppHttpError(403, "FORBIDDEN_ADMIN_ONLY", "Active administrator access is required");
  }
}

function sanitizeSettingValue(value: unknown, isSensitive: boolean): unknown {
  if (isSensitive) {
    return { redacted: true };
  }
  return value;
}

export const SMS_SETTING_KEY = "sms.provider.config";

/**
 * Lists system settings for the active administrator, masking any `isSensitive` values
 * so secrets are never returned to clients (`FR-18-04`, `NFR-6-03`).
 */
export async function listSettingsForAdmin(
  prisma: PrismaClient,
  actor: ActiveAdminActor,
  env: AuthSecurityEnv,
) {
  assertActiveAdmin(actor);

  const settings = await prisma.systemSetting.findMany({
    orderBy: { key: "asc" },
    include: {
      history: {
        orderBy: { effectiveFrom: "desc" },
        take: 5,
      },
    },
  });

  return {
    runtimeSmsMode: env.smsProviderMode,
    liveSmsVendorConfigured: false,
    items: settings.map((setting) => ({
      id: setting.id,
      key: setting.key,
      description: setting.description,
      isSensitive: setting.isSensitive,
      value: sanitizeSettingValue(setting.value, setting.isSensitive),
      updatedAt: setting.updatedAt,
      recentHistory: setting.history.map((h) => ({
        id: h.id,
        effectiveFrom: h.effectiveFrom,
        effectiveTo: h.effectiveTo,
        changeReason: h.changeReason,
        value: sanitizeSettingValue(h.value, setting.isSensitive),
      })),
    })),
  };
}

/**
 * Updates SMS provider configuration (`SETTINGS_SMS_UPDATE`, `FR-18-04`, `FR-18-05`, `FR-18-06`):
 * - Requires single-use fresh OTP bound to `SETTINGS_SMS_UPDATE`.
 * - Enforces `POL-12` environment rule (sandbox disallowed in `preview` / `production`).
 * - Records effective-dated `SystemSettingHistory` and immutable `AuditLog` without secrets.
 */
export async function updateSmsSettingsForAdmin(
  prisma: PrismaClient,
  env: AuthSecurityEnv,
  actor: ActiveAdminActor,
  sessionId: string,
  input: UpdateSmsSettingInput,
) {
  assertActiveAdmin(actor);

  const isDeployed = env.appEnv === "preview" || env.appEnv === "production";
  if (isDeployed && input.providerMode === "sandbox") {
    throw new AppHttpError(
      400,
      "SANDBOX_PROHIBITED_IN_DEPLOYED_ENV",
      "Sandbox SMS mode is strictly prohibited in preview and production (POL-12)",
    );
  }

  const trimmedReason = input.changeReason.trim();
  if (!trimmedReason) {
    throw new AppHttpError(400, "VALIDATION_ERROR", "changeReason is required");
  }

  const now = new Date();
  const nextValue: SmsSettingPayload = {
    providerMode: input.providerMode,
    senderIdConfigured: Boolean(input.senderIdConfigured),
    ...(input.notes?.trim() ? { notes: input.notes.trim() } : {}),
  };

  return prisma.$transaction(async (tx) => {
    await consumeActionBoundFreshOtp(tx, {
      userId: actor.id,
      sessionId,
      challengeId: input.challengeId,
      sensitiveAction: "SETTINGS_SMS_UPDATE",
      now,
    });

    const existing = await tx.systemSetting.findUnique({
      where: { key: SMS_SETTING_KEY },
      select: { id: true },
    });

    const setting = existing
      ? await tx.systemSetting.update({
          where: { id: existing.id },
          data: {
            value: nextValue as unknown as Prisma.InputJsonValue,
            description: "SMS transport mode and non-secret provider metadata (POL-12)",
            isSensitive: false,
            updatedByUserId: actor.id,
          },
        })
      : await tx.systemSetting.create({
          data: {
            key: SMS_SETTING_KEY,
            value: nextValue as unknown as Prisma.InputJsonValue,
            description: "SMS transport mode and non-secret provider metadata (POL-12)",
            isSensitive: false,
            updatedByUserId: actor.id,
          },
        });

    await tx.systemSettingHistory.updateMany({
      where: {
        settingId: setting.id,
        effectiveTo: null,
      },
      data: {
        effectiveTo: now,
      },
    });

    const history = await tx.systemSettingHistory.create({
      data: {
        settingId: setting.id,
        settingKey: setting.key,
        value: nextValue as unknown as Prisma.InputJsonValue,
        effectiveFrom: now,
        effectiveTo: null,
        changeReason: trimmedReason,
        changedByUserId: actor.id,
      },
    });

    await recordAuditEvent(tx, {
      actorUserId: actor.id,
      actorRoleSnapshot: actor.role,
      action: "SETTINGS_SMS_UPDATED",
      entityType: "SystemSetting",
      entityId: setting.id,
      requestId: input.requestId,
      metadata: {
        settingKey: setting.key,
        providerMode: nextValue.providerMode,
        senderIdConfigured: nextValue.senderIdConfigured,
        historyId: history.id,
      },
    });

    return {
      setting: {
        id: setting.id,
        key: setting.key,
        value: nextValue,
        updatedAt: setting.updatedAt,
      },
      historyId: history.id,
    };
  });
}
